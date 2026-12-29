import React from 'react';
import { View } from 'react-native';

import type { Tier } from '../../mmr/types';
import RankEmblem from '../ui/RankEmblem';

/**
 * Legacy shim: the rank plate in a fixed box, without division pips.
 * New code should use RankEmblem.
 */
export default function RankBadge({ tier, size = 44 }: { tier: Tier; size?: number }) {
  return (
    <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
      <RankEmblem tier={tier} size={size} />
    </View>
  );
}
