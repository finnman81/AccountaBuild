import React from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import type { Division, Tier } from '../../mmr/types';
import { colors, tierColors } from '../../theme/colors';

type Props = {
  tier: Tier;
  /** Plate diameter in dp. Common: 104 (rank-up), 54 (week review), 34 (Today row), 12 (beside text). */
  size?: number;
  /** 1 = I (top of tier) … 4 = IV (bottom). Drawn as pips only: put the numeral in the text beside it. */
  division?: Division | null;
  /** Division pips below the plate. Defaults to on when a division is present. */
  showPips?: boolean;
  /** Plain plate for use beside text (leaderboards, chips): no lettering, no pips. */
  inline?: boolean;
};

/** Below this the stamped rank name can't be read. */
const LETTERED_FROM = 48;
/** Up to this the plate gets its heaviest rim and hub. */
const TINY_TO = 20;

// Drawn by scripts/export-rank-plates.py from the same art as the videos.
const PLATES: Record<Tier, { full: ImageSourcePropType; small: ImageSourcePropType; tiny: ImageSourcePropType }> = {
  Iron: { full: require('../../../assets/ranks/iron.png'), small: require('../../../assets/ranks/iron-small.png'), tiny: require('../../../assets/ranks/iron-tiny.png') },
  Bronze: { full: require('../../../assets/ranks/bronze.png'), small: require('../../../assets/ranks/bronze-small.png'), tiny: require('../../../assets/ranks/bronze-tiny.png') },
  Silver: { full: require('../../../assets/ranks/silver.png'), small: require('../../../assets/ranks/silver-small.png'), tiny: require('../../../assets/ranks/silver-tiny.png') },
  Gold: { full: require('../../../assets/ranks/gold.png'), small: require('../../../assets/ranks/gold-small.png'), tiny: require('../../../assets/ranks/gold-tiny.png') },
  Platinum: { full: require('../../../assets/ranks/plat.png'), small: require('../../../assets/ranks/plat-small.png'), tiny: require('../../../assets/ranks/plat-tiny.png') },
  Diamond: { full: require('../../../assets/ranks/diamond.png'), small: require('../../../assets/ranks/diamond-small.png'), tiny: require('../../../assets/ranks/diamond-tiny.png') },
  Master: { full: require('../../../assets/ranks/master.png'), small: require('../../../assets/ranks/master-small.png'), tiny: require('../../../assets/ranks/master-tiny.png') },
  Challenger: { full: require('../../../assets/ranks/challenger.png'), small: require('../../../assets/ranks/challenger-small.png'), tiny: require('../../../assets/ranks/challenger-tiny.png') },
};

/** The big cut, for the rank card. */
export const CARD_PLATES: Record<Tier, ImageSourcePropType> = {
  Iron: require('../../../assets/ranks/iron-card.png'),
  Bronze: require('../../../assets/ranks/bronze-card.png'),
  Silver: require('../../../assets/ranks/silver-card.png'),
  Gold: require('../../../assets/ranks/gold-card.png'),
  Platinum: require('../../../assets/ranks/plat-card.png'),
  Diamond: require('../../../assets/ranks/diamond-card.png'),
  Master: require('../../../assets/ranks/master-card.png'),
  Challenger: require('../../../assets/ranks/challenger-card.png'),
};

/** The rank as a weight plate: the metal is the tier, the pips are the division. */
export default function RankEmblem({ tier, size = 66, division = null, showPips, inline = false }: Props) {
  const cut = size <= TINY_TO ? 'tiny' : inline || size < LETTERED_FROM ? 'small' : 'full';
  // fadeDuration: Android fades images in by default, which reads as a flicker in lists.
  const plate = <Image source={PLATES[tier][cut]} style={{ width: size, height: size }} fadeDuration={0} />;

  if (inline || division == null || showPips === false) return plate;

  const pip = Math.max(5, Math.round(size * 0.09));
  const filled = 5 - division; // I → 4 pips, IV → 1 pip
  return (
    <View style={{ alignItems: 'center' }}>
      {plate}
      <View style={{ flexDirection: 'row', gap: pip, marginTop: Math.max(6, Math.round(size * 0.12)) }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ width: pip, height: pip, borderRadius: pip / 2, backgroundColor: i < filled ? tierColors[tier].start : colors.ringNotLogged }} />
        ))}
      </View>
    </View>
  );
}
