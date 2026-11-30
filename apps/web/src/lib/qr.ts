import type { Campaign } from './types';

/** Live, scheduled, ended or paused, from the active flag and the campaign dates. */
export function campaignState(campaign: Pick<Campaign, 'isActive' | 'endsOn' | 'startsOn'>): {
  label: string;
  live: boolean;
} {
  const today = new Date().toISOString().slice(0, 10);
  if (!campaign.isActive) return { label: 'Paused', live: false };
  if (campaign.endsOn && campaign.endsOn.slice(0, 10) < today) return { label: 'Ended', live: false };
  if (campaign.startsOn && campaign.startsOn.slice(0, 10) > today) return { label: 'Scheduled', live: false };
  return { label: 'Live', live: true };
}
