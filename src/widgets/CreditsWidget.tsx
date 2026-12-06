import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { formatDollars } from '../utils/credits';

export interface CreditsWidgetProps {
  creditsCents: number;
  dailyCapCents: number;
  isGuest: boolean;
}

export function CreditsWidget({ creditsCents, dailyCapCents, isGuest }: CreditsWidgetProps) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: '#FFFDF9',
        borderRadius: 16,
        borderWidth: 3,
        borderColor: '#000000',
        padding: 12,
        justifyContent: 'space-between',
      }}
    >
      <FlexWidget
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: 'match_parent',
        }}
      >
        <FlexWidget
          style={{
            backgroundColor: '#FFE9A6',
            borderRadius: 8,
            borderWidth: 2,
            borderColor: '#000000',
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <TextWidget
            text="CARDLY AI"
            style={{ fontSize: 10, fontWeight: '900', color: '#000000' }}
          />
        </FlexWidget>

        <TextWidget
          text={isGuest ? 'GUEST' : 'DAILY'}
          style={{ fontSize: 10, fontWeight: '800', color: '#555555' }}
        />
      </FlexWidget>

      <FlexWidget style={{ marginTop: 4 }}>
        <TextWidget
          text={formatDollars(creditsCents)}
          style={{ fontSize: 26, fontWeight: '900', color: '#000000' }}
        />
        <TextWidget
          text={`of ${formatDollars(dailyCapCents)} daily allowance`}
          style={{ fontSize: 11, fontWeight: '600', color: '#555555' }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
