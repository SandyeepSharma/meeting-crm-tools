import { describe, expect, it, vi } from "vitest";

import { applyAttendees, defaultTarget, isAttendeeLabel, type Attendee } from "./attendeeMerge";

const part = (id: number, name: string, role: string, label?: string, talk = 10) =>
  ({ id, display_name: name, role, speaker_label: label ?? name, talk_pct: talk, contact_id: null }) as never;

describe("who was on this call", () => {
  const rahul = part(1, "Rahul", "self");
  const meera = part(2, "Dr. Meera Kulkarni", "attendee", "Meera", 40);
  const attendees: Attendee[] = [
    { name: "Rahul", contact_id: null, label: "Rahul", participant: rahul, isSelf: true },
    { name: "Dr. Meera Kulkarni", contact_id: 7, label: "Meera", participant: meera },
  ];

  it("defaults stray voices to the only other person", () => {
    expect(defaultTarget(attendees)).toBe("Meera");
    expect(isAttendeeLabel(attendees, "meera")).toBe(true);
    expect(isAttendeeLabel(attendees, "Speaker 3")).toBe(false);
  });

  it("relabels lines, drops invented people, marks participants edited and learns the label", async () => {
    const dataProvider = { delete: vi.fn(), update: vi.fn(), create: vi.fn() };
    const remember = vi.fn();
    const meeting = {
      id: 4,
      title: "Call",
      edited_fields: [],
      transcript_segments: [
        { speaker: "Rahul", start_sec: 0, end_sec: 1, text: "hi" },
        { speaker: "Speaker 3", start_sec: 1, end_sec: 2, text: "hello" },
        { speaker: "Hospital owner", start_sec: 2, end_sec: 3, text: "yes" },
      ],
    };
    const ghost = part(3, "Speaker 3", "attendee", "Speaker 3", 20);
    const msg = await applyAttendees(
      { dataProvider, meeting, participants: [rahul, meera, ghost], remember } as never,
      attendees,
      { "Speaker 3": "Meera", "Hospital owner": "Meera" },
    );
    expect(msg).toContain("Meera");
    expect(dataProvider.delete).toHaveBeenCalledTimes(1);
    const metaCall = dataProvider.update.mock.calls.find((c) => c[0] === "meetings")!;
    expect(metaCall[1].data.edited_fields).toContain("participants");
    expect(metaCall[1].data.transcript_segments.map((s: { speaker: string }) => s.speaker)).toEqual(["Rahul", "Meera", "Meera"]);
    const meeraUpdate = dataProvider.update.mock.calls.find((c) => c[0] === "meeting_participants" && c[1].id === 2)!;
    expect(meeraUpdate[1].data.talk_pct).toBe(60);
    expect(remember).not.toHaveBeenCalledWith("speaker_alias", "Speaker 3", expect.anything(), 4);
    expect(remember).toHaveBeenCalledWith("note", expect.stringContaining("speaker 3"), expect.anything(), 4);
  });
});
