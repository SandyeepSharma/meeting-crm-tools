import type { Meeting } from "../types";
import { MeetingList } from "./MeetingList";
import { MeetingShow } from "./MeetingShow";

export default {
  list: MeetingList,
  show: MeetingShow,
  recordRepresentation: (record: Meeting) => record.title,
};
