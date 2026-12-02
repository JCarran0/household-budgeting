/**
 * Business Settings API module — Phase 7.5
 *
 * Covers GET /business/settings (read header) and PUT /business/settings
 * (update header). Only meaningful in a business workspace.
 */
import type { AxiosInstance } from 'axios';
import type { MarketingAllowanceSettings, StatementHeader } from '../../../../shared/types';

export interface BusinessSettingsResponse {
  header: StatementHeader;
  /** null when marketing billing is off (REQ-044). */
  marketing: MarketingAllowanceSettings | null;
}

function isBusinessSettingsResponse(data: unknown): data is BusinessSettingsResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'header' in data &&
    typeof (data as { header: unknown }).header === 'object'
  );
}

/** Older servers omit `marketing`; treat that as off. */
function normalize(data: BusinessSettingsResponse): BusinessSettingsResponse {
  return { header: data.header, marketing: data.marketing ?? null };
}

export function createBusinessSettingsApi(client: AxiosInstance) {
  return {
    /**
     * Fetch the stored StatementHeader (business + client identity).
     * GET /business/settings
     */
    async getBusinessSettings(): Promise<BusinessSettingsResponse> {
      const { data } = await client.get<unknown>('/business/settings');
      if (!isBusinessSettingsResponse(data)) {
        throw new Error('Invalid response from GET /business/settings');
      }
      return normalize(data);
    },

    /**
     * Persist the StatementHeader and, when given, the marketing allowance.
     * PUT /business/settings. `marketing`: undefined keeps the stored value,
     * null turns marketing billing off.
     */
    async updateBusinessSettings(
      header: StatementHeader,
      marketing?: MarketingAllowanceSettings | null,
    ): Promise<BusinessSettingsResponse> {
      const body = marketing === undefined ? { header } : { header, marketing };
      const { data } = await client.put<unknown>('/business/settings', body);
      if (!isBusinessSettingsResponse(data)) {
        throw new Error('Invalid response from PUT /business/settings');
      }
      return normalize(data);
    },
  };
}
