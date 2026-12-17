import { useDataProvider, useNotify } from "ra-core";

import type { CrmDataProvider } from "../providers/types";
import {
  useConfigurationContext,
  useConfigurationUpdater,
} from "../root/ConfigurationContext";
import type { DealStage } from "../types";

/** Saves the stage list to the configuration row and refreshes the app config (PRD 7.11). */
export const useSaveDealStages = () => {
  const config = useConfigurationContext();
  const setConfig = useConfigurationUpdater();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();

  return async (
    dealStages: DealStage[],
    dealPipelineStatuses: string[] = config.dealPipelineStatuses,
  ) => {
    try {
      const saved = await dataProvider.updateConfiguration({
        ...config,
        dealStages,
        dealPipelineStatuses,
      });
      setConfig(saved);
      return true;
    } catch (e) {
      notify(`Could not save the stages: ${(e as Error).message}`, {
        type: "error",
      });
      return false;
    }
  };
};
