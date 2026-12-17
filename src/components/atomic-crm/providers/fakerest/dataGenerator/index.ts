import { buildDemoTables } from "../../../wispr/demo/buildDemoTables";
import { wisprDefaultConfiguration } from "../../../wispr/defaultConfig";
import { generateSales } from "./sales";
import { generateTags } from "./tags";
import type { Db } from "./types";

// Wispr CRM: the demo uses the anonymised meeting seed instead of random faker data,
// so the demo, the Showcase video and the e2e tests all tell the same story.
export default (): Db => {
  const db = {} as Db;
  db.sales = generateSales(db);
  db.tags = generateTags(db);
  const wispr = buildDemoTables();
  Object.assign(db, wispr);
  db.contact_notes = [];
  db.deal_notes = [];
  db.configuration = [
    {
      id: 1,
      config: wisprDefaultConfiguration.appConfig as unknown as Db["configuration"][number]["config"],
    },
  ];
  return db;
};
