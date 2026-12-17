import { PRODUCT_NAME } from "../../../../product.config.ts";
import type { ConfigurationContextValue } from "./ConfigurationContext";
import {
  defaultWisprSettings,
  wisprDefaultConfiguration,
} from "../wispr/defaultConfig";
// Import the logos as module assets so Vite resolves their URL relative to the
// JS chunk (import.meta.url), not the current route. A plain "./logos/..." path
// breaks on nested routes like /oauth/consent and under a deployment sub-path.
import darkModeLogo from "./logos/logo_atomic_crm_dark.svg";
import lightModeLogo from "./logos/logo_atomic_crm_light.svg";

export const defaultDarkModeLogo = darkModeLogo;
export const defaultLightModeLogo = lightModeLogo;

export const defaultCurrency = "INR";

export const defaultTitle = PRODUCT_NAME;

export const defaultCompanySectors = wisprDefaultConfiguration.appConfig.companySectors;

export const defaultDealStages = wisprDefaultConfiguration.appConfig.dealStages;

export const defaultDealPipelineStatuses =
  wisprDefaultConfiguration.appConfig.dealPipelineStatuses;

export const defaultDealCategories = wisprDefaultConfiguration.appConfig.dealCategories;

export const defaultNoteStatuses = wisprDefaultConfiguration.appConfig.noteStatuses;

export const defaultTaskTypes = wisprDefaultConfiguration.appConfig.taskTypes;

export const defaultConfiguration: ConfigurationContextValue = {
  companySectors: defaultCompanySectors,
  currency: defaultCurrency,
  dealCategories: defaultDealCategories,
  dealPipelineStatuses: defaultDealPipelineStatuses,
  dealStages: defaultDealStages,
  noteStatuses: defaultNoteStatuses,
  taskTypes: defaultTaskTypes,
  title: defaultTitle,
  darkModeLogo: defaultDarkModeLogo,
  lightModeLogo: defaultLightModeLogo,
  wispr: defaultWisprSettings,
};
