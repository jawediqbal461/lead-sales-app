import { useQuery } from '@tanstack/react-query'
import { getCampaignTypes } from '../api/client'

export interface CampaignType {
  key: string
  label: string
  leadTypes: string[]
  defaultOffer: string
}

export function useCampaignTypes(): CampaignType[] {
  return useQuery<CampaignType[]>({ queryKey: ['campaign-types'], queryFn: getCampaignTypes, staleTime: Infinity }).data ?? []
}

/** Mirrors typeOf() on the server */
export function typeKey(campaign: { campaignType?: string | null; name: string }): string {
  return campaign.campaignType ?? /(influencer|affiliate|ecommerce|direct_outreach)\s*$/.exec(campaign.name)?.[1] ?? 'direct_outreach'
}

export const withProduct = (offer: string, product: string) => offer.replace('our product', product || 'our product')
