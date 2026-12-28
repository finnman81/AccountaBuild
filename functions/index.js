/**
 * AccountaBuild Cloud Functions.
 *
 * Push types (all delivered via functions/push-helper.js, which parses Expo
 * tickets and clears dead tokens):
 *  - sendSocialPush:       cheers/nudges from the pushQueue (client enqueues)
 *  - sendChatPush:         new group chat messages (throttled per recipient)
 *  - sendTeamActivityPush: a teammate's first log of the day
 *  - streakRiskReminder:   daily 18:00 ET "log today or fall off pace"
 *  - updateMmrScheduled:   weekly FP compute + rank-change & Monday-recap pushes
 *
 * Prefs: users/{uid}.notifPrefs mirrors the app's local toggles; a missing
 * field means ENABLED. Nudges additionally require allowNudges === true.
 *   chatMessages   - group chat
 *   streakReminder - 18:00 ET "log today"
 *   weeklyRecap    - Monday recap + rank-change pushes
 *   teamActivity   - DAILY crew chatter: first-log-of-day, daily champion
 *   milestones     - RARE crew moments: goal completions, tier promotions,
 *                    challenge start/end
 * teamActivity vs milestones split 2026-07-31: one flag gated both, so the
 * only way to mute the daily chatter was to also miss teammates finishing
 * goals (user feedback: "the notifications are too much").
 */
const { onDocumentCreated, onDocumentDeleted, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { computeUserWeek, computeUserUpToCurrentWeek } = require('./mmr-compute');
const { ensureSeasonRollover } = require('./mmr-season');
const { deleteAccount } = require('./account-deletion');
const { evaluateStreakRisk, evaluateDailyChampion, evaluateVacationPrompt, evaluateSignNudge, isHibernating, evaluateGoalDeadline } = require('./notif-logic');
const { setHibernation, wakeExpiredHibernations } = require('./hibernation');
const { publishCelebration } = require('./celebrations');

exports.setHibernation = setHibernation;
exports.vacation = require('./vacation').vacation;
exports.friends = require('./friends').friends;
exports.streakMilestone = require('./streak-milestone').streakMilestone;
const core = require('./mmr-core');
const { sendExpoPushes, isExpoToken, prefEnabled, inQuietHours } = require('./push-helper');
const { renderHype } = require('./hype-catalog');

initializeApp();
const db = getFirestore();

const { getNotifConfig, effectiveLevel, reminderTimesFor } = require('./notif-level');
const TZ = core.DEFAULT_TZ; // America/New_York
const CHAT_THROTTLE_MS = 10 * 60 * 1000; // one chat push per recipient per group per 10 min

const ROMAN = ['', 'I', 'II', 'III', 'IV'];
function rankLabel(band) {
  return `${band.tier}${band.division ? ` ${ROMAN[band.division]}` : ''}`;
}

async function getGroupMemberUids(groupId) {
  const snap = await db.collection('groups').doc(groupId).collection('members').get();
  return snap.docs.map((d) => d.id);
}

/** Batch-fetch user docs; returns Map<uid, data>. */
async function getUsers(uids) {
  const out = new Map();
  await Promise.all(
    uids.map(async (uid) => {
      const snap = await db.doc(`users/${uid}`).get();
      if (snap.exists) out.set(uid, snap.data() || {});
    }),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Cheers / nudges (pushQueue)
// ---------------------------------------------------------------------------
exports.sendSocialPush = onDocumentCreated('pushQueue/{id}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const data = snap.data() || {};
  const { toUid, fromUid, fromName, type } = data;
  const cleanup = () => snap.ref.delete().catch(() => {});

  if (!toUid || (type !== 'cheer' && type !== 'nudge' && type !== 'reaction')) {
    await cleanup();
    return;
  }

  try {
    const userSnap = await db.doc(`users/${toUid}`).get();
    const user = userSnap.exists ? userSnap.data() : null;
    const token = user && user.expoPushToken;

    // Nudges require the recipient to have opted in; cheers/reactions are always allowed.
    // A hibernating member is never nudged either — "you haven't logged" aimed
    // at someone deployed or injured is the one push guaranteed to land wrong.
    // Cheers still get through: being missed is the point of the feature.
    // Shared helper: respects awake:true and legacy 'x' ranges.
    const asleep = isHibernating(user, core.isoWeekIdInTz(new Date(), TZ));
    if (type === 'nudge' && asleep) {
      await cleanup();
      return;
    }
    // Booked vacation gets the same courtesy as hibernation.
    if (type === 'nudge') {
      const wkNow = core.isoWeekIdInTz(new Date(), TZ);
      const vac = await db.doc(`users/${toUid}/weekly/${wkNow}`).get().then((s) => s.exists && s.data().vacation === true).catch(() => false);
      if (vac) {
        await cleanup();
        return;
      }
    }
    if (type === 'nudge' && !(user && user.allowNudges === true)) {
      await cleanup();
      return;
    }

    // SHARED-GROUP GUARD. pushQueue rules only check that fromUid is you —
    // nothing stopped a crafted client from cheering/nudging ANY uid in the
    // database. Harmless among 7 friends, a spam-and-harassment vector the day
    // the app is public. The visibility index is server-maintained and already
    // means exactly "these two share a group", so it's the cheapest correct
    // check (no member-list scans).
    if (fromUid && fromUid !== toUid) {
      const shareGroup = await db.doc(`visibility/${toUid}/canSee/${fromUid}`).get()
        .then((s) => s.exists)
        .catch(() => false);
      if (!shareGroup) {
        console.log('[sendSocialPush] dropped: no shared group', fromUid, '->', toUid);
        await cleanup();
        return;
      }
    }

    // Blocks are enforced BOTH directions, server-side. Client-side filtering
    // alone would let a blocked person keep cheering (the app just wouldn't
    // show it) — a harassment channel the moment the app is public.
    if (fromUid) {
      const [theyBlockedMe, iBlockedThem] = await Promise.all([
        db.doc(`users/${toUid}/blocks/${fromUid}`).get().then((s) => s.exists).catch(() => false),
        db.doc(`users/${fromUid}/blocks/${toUid}`).get().then((s) => s.exists).catch(() => false),
      ]);
      if (theyBlockedMe || iBlockedThem) {
        console.log('[sendSocialPush] dropped: block between', fromUid, 'and', toUid);
        await cleanup();
        return;
      }
    }

    const name = (fromName && String(fromName)) || 'A teammate';
    const emoji = (data.emoji && String(data.emoji)) || '💪';
    const logType = (data.logType && String(data.logType)) || 'log';
    // A picked hype variant renders from the SERVER catalog (renderHype also
    // enforces kind === type, so a nudge can't masquerade as a cheer to dodge
    // the allowNudges gate). Unknown/absent id falls back to the original copy.
    const hyped = renderHype(data.hypeId, type, name);
    const message =
      hyped ||
      (type === 'cheer'
        ? { title: '💪 You got a cheer', body: `${name} cheered you on!` }
        : type === 'reaction'
          ? { title: `${emoji} ${name} reacted`, body: `${name} reacted ${emoji} to your ${logType === 'calories' ? 'calorie log' : logType === 'weight' ? 'weigh-in' : logType}` }
          : { title: '👋 Nudge', body: `${name} nudged you to log today.` });

    // Record an in-app Activity item regardless of push delivery (so the bell
    // shows it even when the recipient has notifications off / no token).
    await db.collection('users').doc(toUid).collection('activity').add({
      type,
      fromUid: fromUid || null,
      fromName: name,
      title: message.title,
      body: message.body,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    }).catch((e) => console.warn('[sendSocialPush] activity write failed', e));

    if (isExpoToken(token)) {
      await sendExpoPushes(db, [
        {
          uid: toUid,
          token,
          title: message.title,
          body: message.body,
          data: { type, fromUid: fromUid || null, screen: 'Activity' },
        },
      ]);
    }
  } catch (e) {
    console.error('[sendSocialPush] failed', e);
  } finally {
    await cleanup();
  }
});

// ---------------------------------------------------------------------------
// Chat message pushes
// ---------------------------------------------------------------------------
exports.sendChatPush = onDocumentCreated('groups/{groupId}/messages/{messageId}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const msg = snap.data() || {};
  const groupId = event.params.groupId;
  const senderUid = String(msg.uid || '');
  const text = String(msg.text || '').trim();
  if (!senderUid || !text) return;
  // System lines (weekly recap, streak chat lines) already reach people as
  // their own pushes; pushing the chat copy too doubled them (2026-10-27).
  if (msg.system === true || senderUid === 'system') return;
  if (inQuietHours(new Date(), TZ)) return;

  try {
    const [memberUids, groupSnap, senderSnap] = await Promise.all([
      getGroupMemberUids(groupId),
      db.doc(`groups/${groupId}`).get(),
      db.doc(`publicUsers/${senderUid}`).get(),
    ]);
    const groupName = (groupSnap.exists && groupSnap.data().name) || 'Group chat';
    // System messages (weekly recap, challenge announcements) carry their own
    // senderName; humans resolve through publicUsers.
    const senderName =
      (msg.senderName && String(msg.senderName)) ||
      (senderSnap.exists && senderSnap.data().displayName) ||
      'A teammate';

    const recipients = memberUids.filter((uid) => uid !== senderUid);
    if (!recipients.length) return;
    const users = await getUsers(recipients);

    const now = Date.now();
    const items = [];
    for (const uid of recipients) {
      const u = users.get(uid);
      if (!u || !isExpoToken(u.expoPushToken)) continue;
      if (!prefEnabled(u, 'chatMessages')) continue;
      const marker = u.chatPushMarkers && u.chatPushMarkers[groupId];
      const markerMs = marker && typeof marker.toMillis === 'function' ? marker.toMillis() : 0;
      if (now - markerMs < CHAT_THROTTLE_MS) continue;
      items.push({
        uid,
        token: u.expoPushToken,
        title: `💬 ${groupName}`,
        body: `${senderName}: ${text.length > 120 ? `${text.slice(0, 117)}…` : text}`,
        data: { type: 'chat', screen: 'GroupChat', groupId },
      });
    }
    if (!items.length) return;

    await sendExpoPushes(db, items);
    await Promise.all(
      items.map((m) =>
        db
          .doc(`users/${m.uid}`)
          .set({ chatPushMarkers: { [groupId]: Timestamp.now() } }, { merge: true })
          .catch(() => {}),
      ),
    );
  } catch (e) {
    console.error('[sendChatPush] failed', e);
  }
});

// ---------------------------------------------------------------------------
// Teammate activity pushes (first log of the day only)
// ---------------------------------------------------------------------------
// Workouts and photos only. A weigh-in or a calorie entry is not news, and
// two members weighing in every morning was most of what teammates received
// (Cait's week, 2026-10-27: ~7 team pushes a day, mostly weigh-ins).
const LOG_VERBS = {
  workout: 'logged a workout 💪',
  photo: 'posted a progress photo 📸',
};

exports.sendTeamActivityPush = onDocumentCreated('groups/{groupId}/logs/{logId}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const log = snap.data() || {};
  const groupId = event.params.groupId;
  const authorUid = String(log.uid || '');
  const type = String(log.type || '');
  const date = String(log.date || '');
  const verb = LOG_VERBS[type];
  if (!authorUid || !verb) return;
  if (log.backfilled === true) return; // copied history (scripts/_backfill-logs-all-groups.js), not news

  const now = new Date();
  // Health syncs backfill older days — only announce logs for today.
  if (date !== core.yyyyMmDdInTz(now, TZ)) return;
  if (inQuietHours(now, TZ)) return;

  try {
    // Only the author's FIRST log of the day triggers a push (anti-spam:
    // someone logging 4 meals shouldn't ping the group 4 times).
    const todaysLogs = await db
      .collection('groups').doc(groupId).collection('logs')
      .where('uid', '==', authorUid)
      .where('date', '==', date)
      .limit(2)
      .get();
    if (todaysLogs.size > 1) return;

    const [memberUids, authorSnap] = await Promise.all([
      getGroupMemberUids(groupId),
      db.doc(`publicUsers/${authorUid}`).get(),
    ]);
    const authorName = (authorSnap.exists && authorSnap.data().displayName) || 'A teammate';

    const recipients = memberUids.filter((uid) => uid !== authorUid);
    if (!recipients.length) return;
    const users = await getUsers(recipients);

    const items = [];
    for (const uid of recipients) {
      const u = users.get(uid);
      if (!u || !isExpoToken(u.expoPushToken)) continue;
      if (!prefEnabled(u, 'teamActivity')) continue;
      // Logs fan out to every group the author is in (same id). Someone who
      // shares two groups with them gets ONE push per log, not one per copy.
      try {
        await db.doc(`pushDedupe/${snap.id}__${uid}`).create({ at: FieldValue.serverTimestamp() });
      } catch {
        continue;
      }
      items.push({
        uid,
        token: u.expoPushToken,
        title: '🏋️ Team activity',
        body: `${authorName} ${verb}`,
        data: { type: 'teamActivity', screen: 'GroupChat', groupId },
      });
    }
    if (items.length) await sendExpoPushes(db, items);
  } catch (e) {
    console.error('[sendTeamActivityPush] failed', e);
  }
});

// ---------------------------------------------------------------------------
// Smart streak-at-risk reminder (daily 18:00 ET)
// ---------------------------------------------------------------------------
exports.streakRiskReminder = onSchedule(
  { schedule: '0 18 * * *', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const now = new Date();
    // Vacation prompt first: a user whose week has gone quiet gets "pause it"
    // INSTEAD of "log now" — never both in one evening.
    const vac = await evaluateVacationPrompt(db, now);
    const vacUids = new Set(vac.items.map((i) => i.uid));
    const { items, evaluated } = await evaluateStreakRisk(db, now);
    // On a level with a reminder, the 6 PM reminder already says "you have
    // not logged". A streak warning the same evening would be the second push
    // about the same thing.
    const lvlCfg = await getNotifConfig(db);
    const riskUsers = await getUsers(items.map((i) => i.uid));
    const hasLevelReminder = (uid) => {
      const u = riskUsers.get(uid) || {};
      const level = effectiveLevel(u, uid, lvlCfg);
      return !!level && reminderTimesFor(level, u).length > 0;
    };
    const riskItems = items.filter((i) => !vacUids.has(i.uid) && !hasLevelReminder(i.uid));

    // Sign nudge (Mondays only, and only for people who have NEVER signed).
    // Lowest priority of the three: anyone already receiving a vacation prompt
    // or a streak warning tonight is not also told to sign — one evening, one
    // push, or the whole set gets muted.
    const claimed = new Set([...vacUids, ...riskItems.map((i) => i.uid)]);
    // Weekly signing is switched off in the app (2026-10-25), so no nudge.
    const SIGNING_ENABLED = false;
    const sign = SIGNING_ENABLED ? await evaluateSignNudge(db, now) : { items: [], weekId: null };
    const signItems = sign.items.filter((i) => !claimed.has(i.uid));

    // Goal-deadline nudge, same one-push-per-evening rule.
    const claimed2 = new Set([...claimed, ...signItems.map((i) => i.uid)]);
    const deadline = await evaluateGoalDeadline(db, now);
    const deadlineItems = deadline.items.filter((i) => !claimed2.has(i.uid));
    const deadlineUids = new Set(deadlineItems.map((i) => i.uid));

    const toSend = [...vac.items, ...riskItems, ...signItems, ...deadlineItems];
    const result = toSend.length ? await sendExpoPushes(db, toSend) : { sent: 0 };
    await Promise.all([
      // Goals past their date close whether or not a push goes out.
      ...deadline.closes.map((c) =>
        c.ref.set({ ...c.patch, endedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {}),
      ),
      ...deadline.stamps
        .filter((st) => deadlineUids.has(st.uid))
        .map((st) =>
          st.ref.set({ deadlineNudgedAt: FieldValue.serverTimestamp(), endedNudges: st.nudges }, { merge: true }).catch(() => {}),
        ),
      ...vac.items.map((i) =>
        db.doc(`users/${i.uid}`).set({ vacationPromptWeekId: vac.weekId }, { merge: true }).catch(() => {}),
      ),
      ...signItems.map((i) =>
        db.doc(`users/${i.uid}`).set({ signNudgeWeekId: sign.weekId }, { merge: true }).catch(() => {}),
      ),
    ]);
    console.log(
      `[streakRiskReminder] evaluated ${evaluated} users, sent ${result.sent} (${vac.items.length} vacation, ${signItems.length} sign, ${deadlineItems.length} deadline, ${deadline.closes.length} goals closed)`,
    );
  },
);

// ---------------------------------------------------------------------------
// Weekly FP compute + rank-change & Monday-recap pushes
// ---------------------------------------------------------------------------
/**
 * updateMmrScheduled: closes/refreshes every user's weekly FP on a schedule.
 *
 * WHY: FP previously only recomputed on a user's OWN device (Profile-screen
 * catch-up) — anyone who didn't open the app kept a frozen score forever
 * (verified in production). This runs the same idempotent weekly compute
 * (functions/mmr-compute.js, parity-tested against the client math) for ALL
 * users every 6 hours. Client-side computes remain and interleave safely.
 *
 * Piggybacked pushes (only between 09:00–21:00 ET so the 6h schedule never
 * wakes anyone at 3am):
 *  - rank change: compare the user's band before/after the compute
 *  - Monday recap: last week's closed weekly doc, once per user per week
 *
 * TODO(season): season rollover (ensureSeasonRollover) is still client-only —
 * inactive users won't soft-reset at the quarter boundary (next: Oct 1).
 */
exports.updateMmrScheduled = onSchedule(
  { schedule: 'every 6 hours', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const now = new Date();
    const hourEt = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(now));
    const pushWindow = hourEt >= 9 && hourEt < 21;
    const isMondayEt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(now) === 'Mon';
    const currentWeekId = core.isoWeekIdInTz(now, TZ);
    const weekDates = core.isoWeekDatesInTz(currentWeekId, TZ);
    const prevWeekEnd = new Date(core.zonedNoonUtcFromYmd(weekDates[0], TZ).getTime() - 24 * 60 * 60 * 1000);
    const prevWeekId = core.isoWeekIdInTz(prevWeekEnd, TZ);

    // Wake anyone whose hibernation range has passed BEFORE scoring, so their
    // first scored week is the grace week rather than a penalized one.
    await wakeExpiredHibernations(db, publishCelebration).catch((e) =>
      console.warn('[updateMmrScheduled] hibernation wake failed', e),
    );

    const users = await db.collection('users').get();
    let ok = 0;
    let failed = 0;
    const pushes = [];

    const currentSeasonId = core.seasonIdFromDate(now, TZ);
    for (const u of users.docs) {
      const before = u.data() || {};
      // Season rollover (server-owned since 2026-07-22; was client-only, so
      // inactive users never soft-reset at the quarter boundary). Cheap skip
      // when already in-season; the rollover itself is idempotent.
      if (String(before.currentSeasonId ?? '') !== currentSeasonId) {
        try {
          await ensureSeasonRollover(db, u.id, now);
        } catch (e) {
          console.error('[updateMmrScheduled] season rollover failed for', u.id, e);
        }
      }
      let results;
      try {
        results = await computeUserUpToCurrentWeek(db, { uid: u.id, apply: true });
        ok += 1;
      } catch (e) {
        failed += 1;
        console.error('[updateMmrScheduled] failed for', u.id, e);
        continue;
      }

      // Daily FP ledger: users/{uid}/fpDaily/{YYYY-MM-DD} = FP as of the LAST
      // compute run of that ET day (runs every 6h, so the final write ≈ the
      // day's closing value). Day-over-day deltas power "Yesterday +N FP" in
      // the app and the FP-based Yesterday's Champion ranking. Server-written
      // only (rules deny clients) so the champion ranking can't be gamed.
      try {
        const lastR = Array.isArray(results) ? [...results].reverse().find((r) => typeof r?.mmrAfter === 'number') : null;
        if (lastR) {
          const dayEt = core.yyyyMmDdInTz(now, TZ);
          await db.doc(`users/${u.id}/fpDaily/${dayEt}`).set(
            { date: dayEt, mmr: Math.round(lastR.mmrAfter), weekId: currentWeekId, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
      } catch (e) {
        console.warn('[updateMmrScheduled] fpDaily write failed for', u.id, e);
      }

      if (!pushWindow || !isExpoToken(before.expoPushToken)) continue;

      try {
        const afterSnap = await db.doc(`users/${u.id}`).get();
        const after = afterSnap.exists ? afterSnap.data() || {} : {};

        // Rank change: band moved during THIS compute run.
        if (typeof before.mmr === 'number' && typeof after.mmr === 'number') {
          const bandBefore = core.bandForMMR(before.mmr);
          const bandAfter = core.bandForMMR(after.mmr);
          if (rankLabel(bandBefore) !== rankLabel(bandAfter)) {
            const up = core.bandOrderIndex(bandAfter) > core.bandOrderIndex(bandBefore);
            pushes.push({
              uid: u.id,
              token: before.expoPushToken,
              title: up ? `📈 Promoted to ${rankLabel(bandAfter)}!` : `📉 Dropped to ${rankLabel(bandAfter)}`,
              body: up ? 'Your week of work paid off. Keep the streak alive.' : 'Log consistently this week to climb back.',
              data: { type: 'rankChange', screen: 'Activity' },
            });
          }
        }

        // Streak-freeze events from the week that just closed: push once per
        // user per week (marker), same personal-milestone treatment as rank
        // changes. The scorer already wrote the in-app activity item.
        if (after.freezePushedWeekId !== prevWeekId) {
          const fzSnap = await db.doc(`users/${u.id}/weekly/${prevWeekId}`).get();
          const fz = fzSnap.exists ? fzSnap.data() || {} : {};
          if (fz.freezeUsed === true || fz.freezeEarned === true) {
            pushes.push({
              uid: u.id,
              token: before.expoPushToken,
              title: fz.freezeUsed ? '🧊 Streak freeze saved you' : '🧊 Streak freeze earned',
              body: fz.freezeUsed
                ? `Last week didn't land, but your ${Number(fz.streakAfter) || 0}-week streak survives. Complete this week to keep it alive.`
                : `${Number(fz.streakAfter) || 0} straight completed weeks. A freeze is banked for when life happens.`,
              data: { type: 'freeze', screen: 'Activity' },
            });
            await db.doc(`users/${u.id}`).set({ freezePushedWeekId: prevWeekId }, { merge: true }).catch(() => {});
          }
        }

        // Monday recap: once per user per week, gated on the weeklyRecap pref.
        if (isMondayEt && prefEnabled(after, 'weeklyRecap') && after.recapPushedWeekId !== prevWeekId) {
          const wkSnap = await db.doc(`users/${u.id}/weekly/${prevWeekId}`).get();
          if (wkSnap.exists) {
            const wk = wkSnap.data() || {};
            const delta = Math.round(Number(wk.deltaMMR) || 0);
            const band = core.bandForMMR(Number(after.mmr) || 0);
            pushes.push({
              uid: u.id,
              token: before.expoPushToken,
              title: `📊 Weekly recap: ${delta >= 0 ? '+' : ''}${delta} FP`,
              body: `You're ${rankLabel(band)}. ${delta >= 0 ? 'New week, keep climbing.' : 'Fresh week, fresh start. Log today.'}`,
              data: { type: 'weeklyRecap', screen: 'Activity' },
            });
            await db.doc(`users/${u.id}`).set({ recapPushedWeekId: prevWeekId }, { merge: true }).catch(() => {});
          }
        }
      } catch (e) {
        console.warn('[updateMmrScheduled] push eval failed for', u.id, e);
      }
    }

    const result = pushes.length ? await sendExpoPushes(db, pushes) : { sent: 0 };
    console.log(`[updateMmrScheduled] done: ${ok} ok, ${failed} failed of ${users.size}; pushes sent ${result.sent}`);
  },
);

// ---------------------------------------------------------------------------
// On-demand FP recompute (callable) — the ONLY scorer entry point clients have
// ---------------------------------------------------------------------------
/**
 * Since 2026-07-22 the client no longer computes/writes FP at all (the dual
 * client scorer in src/services/mmrUpdate.ts is gone and Firestore rules deny
 * client writes to mmr state). Instead the app calls this:
 *  - MmrLiveSettler: mode 'week' a few seconds after any log change, so the
 *    leaderboard settles without waiting for the 6h schedule
 *  - Profile catch-up / pull-to-refresh: mode 'catchup'
 *
 * Auth-scoped to the caller's own uid; runs season rollover first (same order
 * the client used). Concurrency safe: the compute transaction is idempotent
 * and anchored, same as the scheduled run it interleaves with.
 */
// 1GiB: memory also buys CPU on v2 functions. At 256MiB this ran ~16s at p75
// (Sentry, 10/12), mostly cold start + the week compute; it backs pull-to-refresh.
exports.recomputeMyMmr = onCall({ timeoutSeconds: 120, memory: '1GiB' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to recompute your score.');
  const mode = request.data?.mode === 'week' ? 'week' : 'catchup';
  const now = new Date();

  try {
    await ensureSeasonRollover(db, uid, now);
    if (mode === 'week') {
      const weekId = core.isoWeekIdInTz(now, TZ);
      const r = await computeUserWeek(db, { uid, weekId, apply: true, now });
      return { ok: true, weeks: [{ weekId: r.weekId, mmrAfter: r.mmrAfter, deltaMMR: r.deltaMMR }] };
    }
    const results = await computeUserUpToCurrentWeek(db, { uid, apply: true, now });
    return {
      ok: true,
      weeks: results.map((r) => ({ weekId: r.weekId, mmrAfter: r.mmrAfter ?? null, deltaMMR: r.deltaMMR ?? null, error: r.error ?? null })),
    };
  } catch (e) {
    console.error('[recomputeMyMmr] failed for', uid, e);
    throw new HttpsError('internal', 'Recompute failed. The scheduled run will settle your score.');
  }
});

// ---------------------------------------------------------------------------
// Account deletion (App Store Guideline 5.1.1(v))
// ---------------------------------------------------------------------------
/**
 * Delete the CALLER's own account. Server-side by necessity: rules deny client
 * deletes of users/{uid} and publicUsers/{uid} (delete-and-recreate was an
 * FP-reset exploit), so the app cannot tear itself down.
 *
 * Auth-scoped to request.auth.uid — there is deliberately no "delete user X"
 * parameter, so this can never become an account-nuking weapon.
 */
exports.deleteMyAccount = onCall({ timeoutSeconds: 300, memory: '256MiB' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  // Typed confirmation, so a mis-wired button can never delete an account.
  if (request.data?.confirm !== 'DELETE') {
    throw new HttpsError('failed-precondition', 'Confirmation required.');
  }
  try {
    const report = await deleteAccount(db, uid);
    return { ok: true, ...report };
  } catch (e) {
    console.error('[deleteMyAccount] failed for', uid, e);
    throw new HttpsError('internal', 'Could not delete the account. Nothing was lost. Try again.');
  }
});

// ---------------------------------------------------------------------------
// Group weekly recap posted into chat (Mondays 10:00 ET)
// ---------------------------------------------------------------------------
/**
 * Gives the GROUP a heartbeat: one system message per group per week with the
 * top FP gainer, completion count, and streak leader. Delivery to phones rides
 * the existing sendChatPush trigger for free (system messages carry their own
 * senderName). Idempotent via groups/{gid}.chatRecapWeekId.
 */
exports.groupWeeklyRecap = onSchedule(
  { schedule: '0 10 * * 1', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const now = new Date();
    const currentWeekId = core.isoWeekIdInTz(now, TZ);
    const weekDates = core.isoWeekDatesInTz(currentWeekId, TZ);
    const prevWeekEnd = new Date(core.zonedNoonUtcFromYmd(weekDates[0], TZ).getTime() - 24 * 60 * 60 * 1000);
    const prevWeekId = core.isoWeekIdInTz(prevWeekEnd, TZ);

    const groups = await db.collection('groups').get();
    let posted = 0;

    for (const g of groups.docs) {
      try {
        const gData = g.data() || {};
        if (gData.chatRecapWeekId === prevWeekId) continue;
        const memberUids = await getGroupMemberUids(g.id);
        if (memberUids.length < 2) continue;

        let topGainer = null; // { name, delta }
        let completed = 0;
        let scored = 0;
        let streakLeader = null; // { name, weeks }

        // Fetch every member's docs in parallel (was serial per member).
        const perMember = await Promise.all(
          memberUids.map(async (uid) => {
            const [wkSnap, userSnap, pubSnap] = await Promise.all([
              db.doc(`users/${uid}/weekly/${prevWeekId}`).get(),
              db.doc(`users/${uid}`).get(),
              db.doc(`publicUsers/${uid}`).get(),
            ]);
            return { wkSnap, userSnap, pubSnap };
          }),
        );

        for (const { wkSnap, userSnap, pubSnap } of perMember) {
          const name = (pubSnap.exists && pubSnap.data().displayName) || 'A teammate';
          if (wkSnap.exists) {
            const wk = wkSnap.data() || {};
            scored += 1;
            if (wk.completedWeek === true) completed += 1;
            const delta = Math.round(Number(wk.deltaMMR) || 0);
            if (delta > 0 && (!topGainer || delta > topGainer.delta)) topGainer = { name, delta };
          }
          const streakWeeks = userSnap.exists ? Number(userSnap.data().streakWeeks) || 0 : 0;
          if (streakWeeks > 0 && (!streakLeader || streakWeeks > streakLeader.weeks)) {
            streakLeader = { name, weeks: streakWeeks };
          }
        }

        if (scored === 0) continue; // nothing to recap for this group

        const lines = [`📊 Weekly recap: ${prevWeekId}`];
        if (topGainer) lines.push(`🏆 Top gainer: ${topGainer.name} (+${topGainer.delta} FP)`);
        lines.push(`✅ ${completed}/${memberUids.length} completed their week`);
        if (streakLeader) lines.push(`🔥 Streak leader: ${streakLeader.name} (${streakLeader.weeks} wk${streakLeader.weeks === 1 ? '' : 's'})`);
        lines.push('New week starts now. First log sets the pace!');

        await db.collection('groups').doc(g.id).collection('messages').add({
          uid: 'system',
          system: true,
          senderName: 'AccountaBuild',
          text: lines.join('\n'),
          createdAt: FieldValue.serverTimestamp(),
        });
        await db.collection('groups').doc(g.id).set({ chatRecapWeekId: prevWeekId }, { merge: true });
        posted += 1;
      } catch (e) {
        console.error('[groupWeeklyRecap] failed for group', g.id, e);
      }
    }
    console.log(`[groupWeeklyRecap] posted ${posted} of ${groups.size} groups`);
  },
);

// ---------------------------------------------------------------------------
// Challenge lifecycle: start/end announcements (Monday 09:00 ET; challenges
// start and end on week boundaries, so a daily check only ever fired Mondays
// anyway). Push only: the chat copy was a duplicate (Jake, 2026-10-27).
// ---------------------------------------------------------------------------
exports.challengeLifecycle = onSchedule(
  { schedule: '0 9 * * 1', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const now = new Date();
    const currentWeekId = core.isoWeekIdInTz(now, TZ);
    const groups = await db.collection('groups').get();
    let announced = 0;

    for (const g of groups.docs) {
      try {
        const c = (g.data() || {}).challenge;
        if (!c || typeof c.startWeekId !== 'string' || typeof c.durationWeeks !== 'number') continue;

        // ISO week ids (YYYY-WNN) compare correctly as strings.
        let endWeekId = c.startWeekId;
        for (let i = 1; i < Math.max(1, c.durationWeeks); i++) endWeekId = core.nextIsoWeekId(endWeekId, TZ);
        const started = currentWeekId >= c.startWeekId;
        const over = c.status === 'ended' || currentWeekId > endWeekId;
        const name = (c.name && String(c.name)) || 'Challenge';

        const notify = async (title, body, alsoChat) => {
          const memberUids = await getGroupMemberUids(g.id);
          const users = await getUsers(memberUids);
          const items = [];
          for (const uid of memberUids) {
            const u = users.get(uid);
            if (!u || !isExpoToken(u.expoPushToken)) continue;
            if (!prefEnabled(u, 'milestones')) continue;
            items.push({ uid, token: u.expoPushToken, title, body, data: { type: 'challenge', screen: 'Today' } });
          }
          if (items.length) await sendExpoPushes(db, items);
          if (alsoChat) {
            await db.collection('groups').doc(g.id).collection('messages').add({
              uid: 'system',
              system: true,
              senderName: 'AccountaBuild',
              text: `${title}\n${body}`,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        };

        if (over && !c.endNotifiedAt) {
          await notify(`🏆 ${name} is complete!`, 'Check the final standings, then start the next one.', false);
          await g.ref.update({ 'challenge.endNotifiedAt': Timestamp.now() });
          announced += 1;
        } else if (started && !over && !c.startNotifiedAt) {
          await notify(`🏁 ${name} is live!`, `${c.durationWeeks} weeks on the clock. Every log counts. Go.`, false);
          await g.ref.update({ 'challenge.startNotifiedAt': Timestamp.now() });
          announced += 1;
        }
      } catch (e) {
        console.error('[challengeLifecycle] failed for group', g.id, e);
      }
    }
    console.log(`[challengeLifecycle] announced ${announced} of ${groups.size} groups`);
    // Recruit contest launch push (once, on its first Monday).
    try {
      const items = await require('./contest').launchPushItems(db, now);
      if (items.length) {
        const r = await sendExpoPushes(db, items);
        console.log(`[challengeLifecycle] contest launch push sent ${r.sent}`);
      }
    } catch (e) {
      console.error('[challengeLifecycle] contest launch push failed', e);
    }
    // Recruit contest halfway push (once, two weeks in).
    try {
      const items = await require('./contest').midPushItems(db, now);
      if (items.length) {
        const r = await sendExpoPushes(db, items);
        console.log(`[challengeLifecycle] contest halfway push sent ${r.sent}`);
      }
    } catch (e) {
      console.error('[challengeLifecycle] contest halfway push failed', e);
    }
  },
);

// ---------------------------------------------------------------------------
// Yesterday's Champion (daily 08:00 ET)
// ---------------------------------------------------------------------------
/**
 * Morning push per group crowning whoever logged the most yesterday
 * (categories logged 0-3, tiebreak minutes). The champion gets crown copy;
 * teammates get the callout. Days where nobody logged are silently skipped.
 * Gated on notifPrefs.teamActivity; idempotent via groups.dailyChampionDate.
 */
exports.dailyChampion = onSchedule(
  { schedule: '0 8 * * *', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const { results, yDay } = await evaluateDailyChampion(db, new Date());
    const champCfg = await getNotifConfig(db);
    let sent = 0;

    // ONE champion push per member per day. Someone in two groups got two
    // every morning. Their own crown wins; otherwise the biggest group.
    const pushed = new Set();
    const crownGroupOf = new Map();
    const groupsOrder = [...results].sort((a, b) => b.memberUids.length - a.memberUids.length);
    for (const r of groupsOrder) {
      for (const uid of [r.championUid, r.coChampUid].filter(Boolean)) {
        if (!crownGroupOf.has(uid)) crownGroupOf.set(uid, r.groupId);
      }
    }

    for (const r of groupsOrder) {
      try {
        const users = await getUsers(r.memberUids);
        const champs = [r.championUid, r.coChampUid].filter(Boolean);
        const champLabel = r.coChampName ? `${r.championName} & ${r.coChampName}` : r.championName;

        const items = [];
        for (const uid of r.memberUids) {
          const u = users.get(uid);
          if (!u || !isExpoToken(u.expoPushToken)) continue;
          if (!prefEnabled(u, 'teamActivity')) continue;
          const isChamp = champs.includes(uid);
          if (pushed.has(uid)) continue;
          // A member crowned elsewhere hears about that, not this group.
          if (crownGroupOf.has(uid) && crownGroupOf.get(uid) !== r.groupId) continue;
          pushed.add(uid);
          items.push({
            uid,
            token: u.expoPushToken,
            title: isChamp ? '👑 You were yesterday\'s champion!' : '🌅 Yesterday\'s Champion',
            body: isChamp
              ? `${r.line}. Defend the crown today.`
              : effectiveLevel(u, uid, champCfg) && r.loggedCount
                ? `${champLabel} owned yesterday: ${r.line}. ${r.loggedCount} of ${r.memberUids.length} logged. Your move.`
                : `${champLabel} owned yesterday: ${r.line}. Your move.`,
            data: { type: 'dailyChampion', screen: 'Today' },
          });
        }
        if (items.length) {
          const res = await sendExpoPushes(db, items);
          sent += res.sent;
        }
        await db.collection('groups').doc(r.groupId).set({ dailyChampionDate: r.yDay }, { merge: true });
      } catch (e) {
        console.error('[dailyChampion] failed for group', r.groupId, e);
      }
    }
    console.log(`[dailyChampion] ${yDay}: ${results.length} groups, ${sent} pushes`);
  },
);

// ---------------------------------------------------------------------------
// Health-log hygiene (server-side enforcement, version-proof)
// ---------------------------------------------------------------------------
/**
 * Client-side dedupe/tombstones only work once a device has current JS — an
 * old app version happily re-imports deleted or duplicate health samples
 * (observed: Watto's deleted 46m lift resurrected by a pre-update device).
 * This trigger enforces the same rules at the DATA layer on every synced-log
 * create, regardless of app version:
 *  1. tombstoned id -> delete immediately (user deleted it; stay deleted)
 *  2. near-duplicate workout (same uid+date+type, event times within 15 min,
 *     both health-synced) -> keep the longest sample, tombstone the loser
 */
exports.enforceHealthLogHygiene = onDocumentCreated('groups/{groupId}/logs/{logId}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const log = snap.data() || {};
  const { groupId, logId } = event.params;
  if (!log.uid) return;
  // Backfilled copies already passed hygiene in their source group; re-judging
  // them could tombstone a log the member kept.
  if (log.backfilled === true) return;
  const isSynced = !!log.source && log.source !== 'self_reported';

  const tsMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);
  const tombstone = (uid, id, date) =>
    db.doc(`users/${uid}/healthTombstones/${id}`).set(
      { groupId, type: 'workout', date: date ?? null, deletedAt: FieldValue.serverTimestamp(), reason: 'server-hygiene' },
      { merge: true },
    );

  // Manual-vs-synced twin test: a synced workout's ts is its START time and
  // its duration gives the END; a manual log's ts is its SAVE time. People who
  // wear a watch AND log by hand save within minutes of finishing, so the
  // manual save falling inside [start, end + 30min] of a same-type synced
  // workout means one lift recorded twice. Manual wins (app-wide priority) —
  // the synced copy is deleted + tombstoned.
  const MANUAL_DUP_BUFFER_MS = 30 * 60 * 1000;
  // WHOOP syncs manual labor as 'other', so for twin detection ONLY the two
  // types match each other. Nothing else about the types changes.
  const twinType = (l) => {
    const t = l.payload && l.payload.workoutType;
    return t === 'manualLabor' ? 'other' : t;
  };
  const isManualTwin = (syncedLog, manualLog) => {
    if (twinType(syncedLog) !== twinType(manualLog)) return false;
    const start = tsMs(syncedLog.ts);
    const end = start + (Number(syncedLog.payload && syncedLog.payload.durationMinutes) || 0) * 60 * 1000;
    const savedAt = tsMs(manualLog.ts);
    return start > 0 && savedAt >= start && savedAt <= end + MANUAL_DUP_BUFFER_MS;
  };

  try {
    // MANUAL workout: the only hygiene concern is a synced twin that imported
    // FIRST (user finishes lift -> background sync grabs it -> user logs by
    // hand). Remove the synced copy; the manual one is never touched.
    if (!isSynced) {
      if (log.type !== 'workout') return;
      const sameDay = await db
        .collection(`groups/${groupId}/logs`)
        .where('uid', '==', log.uid)
        .where('date', '==', log.date)
        .get();
      for (const other of sameDay.docs) {
        if (other.id === logId) continue;
        const o = other.data() || {};
        if (o.type !== 'workout' || !o.source || o.source === 'self_reported') continue;
        if (isManualTwin(o, log)) {
          await tombstone(log.uid, other.id, o.date);
          await other.ref.delete();
          console.log('[hygiene] removed synced twin of manual log', other.id, `(kept manual ${logId})`);
        }
      }
      return;
    }

    // 1. Resurrection of a user-deleted log.
    const tomb = await db.doc(`users/${log.uid}/healthTombstones/${logId}`).get();
    if (tomb.exists) {
      await snap.ref.delete();
      console.log('[hygiene] re-deleted tombstoned log', logId);
      return;
    }

    // 2. Near-duplicate workout suppression.
    if (log.type !== 'workout') return;
    const myMins = Number(log.payload && log.payload.durationMinutes) || 0;
    const myType = log.payload && log.payload.workoutType;
    const sameDay = await db
      .collection(`groups/${groupId}/logs`)
      .where('uid', '==', log.uid)
      .where('date', '==', log.date)
      .get();

    for (const other of sameDay.docs) {
      if (other.id === logId) continue;
      const o = other.data() || {};
      if (o.type !== 'workout') continue;

      // 2a. Manual twin already exists (sync imported AFTER the hand-log):
      // this synced log is the duplicate — delete self.
      if (!o.source || o.source === 'self_reported') {
        if (isManualTwin(log, o)) {
          await tombstone(log.uid, logId, log.date);
          await snap.ref.delete();
          console.log('[hygiene] removed synced twin', logId, `(manual ${other.id} wins)`);
          return;
        }
        continue;
      }

      // 2b. Synced-vs-synced double-sample (watch + phone).
      if ((o.payload && o.payload.workoutType) !== myType) continue;
      if (Math.abs(tsMs(o.ts) - tsMs(log.ts)) > 15 * 60 * 1000) continue;

      const otherMins = Number(o.payload && o.payload.durationMinutes) || 0;
      // Keep the longest; deterministic doc-id tiebreak so two concurrent
      // trigger runs never delete BOTH copies.
      const iLose = myMins < otherMins || (myMins === otherMins && logId > other.id);
      if (iLose) {
        await tombstone(log.uid, logId, log.date);
        await snap.ref.delete();
        console.log('[hygiene] removed near-duplicate', logId, `(${myMins}m, kept ${otherMins}m)`);
        return;
      } else {
        await tombstone(log.uid, other.id, o.date);
        await other.ref.delete();
        console.log('[hygiene] removed near-duplicate', other.id, `(${otherMins}m, kept ${myMins}m)`);
      }
    }
  } catch (e) {
    console.error('[hygiene] failed', logId, e);
  }
});

// ---------------------------------------------------------------------------
// Visibility index (server-maintained)
// ---------------------------------------------------------------------------
// publicUsers reads are gated on visibility/{viewer}/canSee/{target}. The
// client used to write this index itself, which meant any signed-in user
// could grant THEMSELVES canSee on any uid and read any profile. Rules now
// deny client writes; this trigger is the only writer (admin bypasses rules).
exports.syncVisibility = onDocumentWritten('groups/{groupId}/members/{memberId}', async (event) => {
  const { groupId, memberId } = event.params;
  const created = !event.data?.before?.exists && !!event.data?.after?.exists;
  const removed = !!event.data?.before?.exists && !event.data?.after?.exists;
  if (!created && !removed) return; // member-profile mirror updates churn these docs; membership unchanged

  const uid = memberId; // member doc ids are uids (see getGroupMemberUids)
  const memberUids = await getGroupMemberUids(groupId);
  const others = memberUids.filter((m) => m !== uid);

  // True member count, recounted on every join/leave. The client only ever
  // incremented it on join, so leaves and removals left it drifting high.
  if (removed || created) {
    await db.doc(`groups/${groupId}`).update({ memberCount: memberUids.length }).catch(() => {});
  }

  if (created) {
    const batch = db.batch();
    const stamp = { groupId, updatedAt: FieldValue.serverTimestamp() };
    batch.set(db.doc(`visibility/${uid}/canSee/${uid}`), { targetUid: uid, ...stamp }, { merge: true });
    for (const other of others) {
      batch.set(db.doc(`visibility/${uid}/canSee/${other}`), { targetUid: other, ...stamp }, { merge: true });
      batch.set(db.doc(`visibility/${other}/canSee/${uid}`), { targetUid: uid, ...stamp }, { merge: true });
    }
    await batch.commit();
    console.log(`[visibility] ${uid} joined ${groupId}: granted ${others.length} pairs`);
    return;
  }

  // Departure: revoke each pair UNLESS the two still share some other group.
  const groupIdsOf = async (u) => {
    const snap = await db.collection('users').doc(u).collection('groups').get();
    return new Set(snap.docs.map((d) => String(d.data()?.groupId || d.id)).filter(Boolean));
  };
  const departedGroups = await groupIdsOf(uid);
  departedGroups.delete(groupId); // may lag the member-doc delete; never counts as shared
  const batch = db.batch();
  let revoked = 0;
  for (const other of others) {
    const otherGroups = await groupIdsOf(other);
    if ([...departedGroups].some((g) => otherGroups.has(g))) continue;
    batch.delete(db.doc(`visibility/${uid}/canSee/${other}`));
    batch.delete(db.doc(`visibility/${other}/canSee/${uid}`));
    revoked += 1;
  }
  await batch.commit();
  console.log(`[visibility] ${uid} left ${groupId}: revoked ${revoked} of ${others.length} pairs`);
});

// ---------------------------------------------------------------------------
// Check-ins: quiet member -> teammates reach out -> comeback reward
// ---------------------------------------------------------------------------
const checkIn = require('./check-in');

// Noon ET: people read texts at lunch, and it never collides with the 18:00
// streak push.
exports.checkInScheduled = onSchedule(
  { schedule: '0 12 * * *', timeZone: TZ, timeoutSeconds: 540, memory: '256MiB' },
  async () => {
    const r = await checkIn.findQuietMembers(db, new Date());
    console.log(`[checkIn] flagged ${r.report.length}, pushes ${r.sent}`, JSON.stringify(r.report));
    const rest = await checkIn.restQuietMembers(db, new Date());
    console.log(`[rest] rested ${rest.report.length}, pushes ${rest.sent}`, JSON.stringify(rest.report));
  },
);

exports.checkInOnLog = onDocumentCreated('groups/{groupId}/logs/{logId}', async (event) => {
  const log = event.data?.data() || {};
  const uid = String(log.uid || '');
  if (!uid || log.backfilled === true) return;
  // A rest-day log is a check-in, not a comeback: it doesn't end a rest or post "is back".
  if (log.type === 'rest') return;
  const now = new Date();
  try {
    const woke = await checkIn.wakeRestingOnLog(db, uid);
    await checkIn.restartBonusOnLog(db, {
      uid,
      gid: event.params.groupId,
      date: String(log.date || ''),
      now,
      computeWeek: (u) => computeUserWeek(db, { uid: u, weekId: core.isoWeekIdInTz(now, TZ), apply: true, now }),
    });
    const came = await checkIn.trackComeback(db, {
      gid: event.params.groupId,
      uid,
      date: String(log.date || ''),
      now,
      computeWeek: (u) => computeUserWeek(db, { uid: u, weekId: core.isoWeekIdInTz(now, TZ), apply: true, now }),
    });
    // Rested with no open check-in (gone before the feature, or past its
    // window): the comeback flow stayed silent, so say it here.
    if (woke && !came) {
      const pub = await db.collection('publicUsers').doc(uid).get();
      await checkIn.postChat(db, event.params.groupId, `👊 ${checkIn.firstName(pub.exists && pub.get('displayName'))} is back.`);
    }
  } catch (e) {
    console.error('[checkInOnLog] failed', e);
  }
});

exports.checkInReachOut = onCall(async (request) => {
  const by = request.auth?.uid;
  if (!by) throw new HttpsError('unauthenticated', 'Sign in first.');
  const ok = await checkIn.recordReachOut(db, {
    gid: String(request.data?.groupId || ''),
    uid: String(request.data?.uid || ''),
    by,
  });
  return { ok };
});

// ---------------------------------------------------------------------------
// Social nudge: "Kari and Grace logged today." (2pm ET, tone per member)
// ---------------------------------------------------------------------------
const { evaluateSocialNudge } = require('./social-nudge');
exports.socialNudge = onSchedule(
  { schedule: '0 14 * * *', timeZone: TZ, timeoutSeconds: 300, memory: '256MiB' },
  async () => {
    const { items } = await evaluateSocialNudge(db, new Date());
    const r = items.length ? await sendExpoPushes(db, items) : { sent: 0 };
    console.log(`[socialNudge] candidates ${items.length}, sent ${r.sent}`);
  },
);

// ---------------------------------------------------------------------------
// Daily reminders (server-side; see reminders.js). Every 5 minutes.
// ---------------------------------------------------------------------------
const { evaluateReminderSlots } = require('./reminders');
exports.reminderSlots = onSchedule(
  { schedule: 'every 5 minutes', timeZone: TZ, timeoutSeconds: 240, memory: '256MiB' },
  async () => {
    const { items, evaluated } = await evaluateReminderSlots(db, new Date());
    const r = items.length ? await sendExpoPushes(db, items) : { sent: 0 };
    if (items.length) console.log(`[reminders] evaluated ${evaluated}, sent ${r.sent}`);
  },
);

// ---------------------------------------------------------------------------
// Inviter credit. A new member joined with someone's personal invite code
// (invite-codes.js), or answered "Who got you here?" after joining with the
// group's own code.
// ---------------------------------------------------------------------------
const { rebuildBadgesPublic: rebuildBadgesForInviter } = require('./badges');
const inviteCodes = require('./invite-codes');
exports.invitePreview = onCall(async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { invite: await inviteCodes.previewForCode(db, request.data?.code) };
});
exports.creditInviter = onDocumentWritten('groups/{groupId}/members/{memberId}', async (event) => {
  const isNew = !event.data?.before?.exists;
  const before = event.data?.before?.exists ? event.data.before.data() || {} : {};
  const after = event.data?.after?.exists ? event.data.after.data() || {} : null;
  if (!after) return;
  const { groupId, memberId } = event.params;
  if (isNew) {
    try {
      // Every new member gets a code of their own to share.
      await inviteCodes.ensureInviteCode(db, { groupId, uid: memberId });
      // Joined with a personal code: that code names the inviter. Setting
      // invitedBy runs this function again, and that run gives the credit.
      if (!after.invitedBy) {
        const owner = await inviteCodes.inviterForCode(db, { groupId, code: after.joinCode });
        if (owner && owner !== memberId) await event.data.after.ref.set({ invitedBy: owner }, { merge: true });
      }
    } catch (e) {
      console.error('[creditInviter] invite code failed', e);
    }
  }
  const inviter = typeof after.invitedBy === 'string' ? after.invitedBy : null;
  if (!inviter || before.invitedBy) return; // only the first time it's set
  if (inviter === memberId) return;
  try {
    // The inviter must really be in this group.
    const inv = await db.doc(`groups/${groupId}/members/${inviter}`).get();
    if (!inv.exists) return;
    const [newPub, invPub, groupSnap] = await Promise.all([
      db.doc(`publicUsers/${memberId}`).get(),
      db.doc(`publicUsers/${inviter}`).get(),
      db.doc(`groups/${groupId}`).get(),
    ]);
    const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'A teammate';
    const newName = first(newPub.exists && newPub.get('displayName'));
    const invName = first(invPub.exists && invPub.get('displayName'));
    const groupName = (groupSnap.exists && groupSnap.get('name')) || 'your group';

    await db.collection(`groups/${groupId}/messages`).add({
      uid: 'system', system: true, senderName: 'AccountaBuild',
      text: `🤝 ${newName} joined, thanks to ${invName}.`,
      createdAt: FieldValue.serverTimestamp(),
    });

    // Recruiter count on the private profile; the badge is earned once.
    await db.doc(`users/${inviter}`).set({ recruits: FieldValue.increment(1) }, { merge: true });
    let newBadge = false;
    try {
      await db.doc(`users/${inviter}/badges/achv-recruiter`).create({
        type: 'achievement', achievementId: 'recruiter', title: 'Recruiter', earnedAt: FieldValue.serverTimestamp(),
      });
      newBadge = true;
      await rebuildBadgesForInviter(db, inviter);
    } catch {
      /* already a Recruiter */
    }

    // Both sides get a streak freeze, once per new person.
    const rewarded = await require('./invite-reward')
      .rewardInvite(db, { inviter, memberId, inviterName: invName, memberName: newName })
      .catch((e) => { console.error('[creditInviter] reward', e); return false; });

    const u = (await db.doc(`users/${inviter}`).get()).data() || {};
    if (isExpoToken(u.expoPushToken) && prefEnabled(u, 'milestones')) {
      await sendExpoPushes(db, [{
        uid: inviter,
        token: u.expoPushToken,
        title: `🤝 ${newName} joined ${groupName} thanks to you`,
        body: rewarded
          ? 'You both got a streak freeze. Nobody left behind.'
          : newBadge ? 'Recruiter badge earned. Nobody left behind.' : 'Another one in. Nobody left behind.',
        data: { type: 'recruit', screen: 'GroupChat', groupId },
      }]);
    }
    // Recruit contest (no-op unless one is running and this is a new account).
    await require('./contest').recordReferral(db, { groupId, memberId, inviter }).catch((e) => console.warn('[creditInviter] contest', e));
    console.log(`[creditInviter] ${memberId} -> ${inviter} in ${groupId}`);
  } catch (e) {
    console.error('[creditInviter] failed', e);
  }
});

// A deleted group takes its join codes with it, personal ones included.
exports.cleanupGroupCodes = onDocumentDeleted('groups/{groupId}', async (event) => {
  await require('./friends').deleteRequests(db, event.params.groupId).catch((e) => console.error('[cleanupGroupCodes] requests failed', e));
  const n = await inviteCodes.deleteCodesForGroup(db, event.params.groupId).catch((e) => {
    console.error('[cleanupGroupCodes] failed', e);
    return 0;
  });
  if (n) console.log(`[cleanupGroupCodes] ${event.params.groupId}: ${n} codes`);
});

// One-shot: the post-Thanksgiving pop-up + push, Mon 11/30/2026 8 AM ET
// (broadcast.js). Date-checked and marker-guarded; delete after it runs.
exports.restartBroadcast = onSchedule(
  { schedule: '0 8 30 11 *', timeZone: TZ, timeoutSeconds: 300, memory: '256MiB', retryCount: 2 },
  async () => {
    const r = await require('./broadcast').runRestartBroadcast(db, new Date());
    console.log('[restartBroadcast]', JSON.stringify(r));
  },
);

// One-shot: "Your 2026 is ready", Mon 12/28/2026 10 AM ET (year-recap-push.js).
// Date-checked and marker-guarded; delete after it runs.
exports.yearRecapPush = onSchedule(
  { schedule: '0 10 28 12 *', timeZone: TZ, timeoutSeconds: 300, memory: '256MiB', retryCount: 2 },
  async () => {
    const r = await require('./year-recap-push').runYearRecapPush(db, new Date());
    console.log('[yearRecapPush]', JSON.stringify(r));
  },
);

// Recruit contest scoreboard: re-check qualification (3 log days in a new
// member's first 7) and rewrite public standings. Cheap at this size.
exports.contestTally = onSchedule(
  { schedule: 'every 3 hours', timeZone: TZ, timeoutSeconds: 300, memory: '256MiB' },
  async () => {
    const r = await require('./contest').tallyContest(db, null, new Date());
    console.log('[contestTally]', JSON.stringify(r));
  },
);

// ---------------------------------------------------------------------------
// SILENT SYNC PUSHES (sync-wake.js): wake iPhones whose Apple Health sync has
// not read Health for 50 minutes. No banner, no sound. Builds 41+ only.
// ---------------------------------------------------------------------------
const syncWake = require('./sync-wake');
exports.syncWakeScheduled = onSchedule(
  { schedule: '*/30 6-22 * * *', timeZone: TZ, timeoutSeconds: 120, memory: '256MiB' },
  async () => {
    const r = await syncWake.sendSyncWakes(db, new Date());
    console.log(`[syncWake] picked ${r.picked.length}, sent ${r.sent}${r.off ? ' (off)' : ''}`);
  },
);
