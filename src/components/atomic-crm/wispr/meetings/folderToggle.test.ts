import { describe, expect, it } from "vitest";
import { folderCounts, inFolder, setFolderMembership, toggleFolderId } from "./folderToggle";

describe("folder toggle helpers", () => {
  it("adds a folder when missing", () => {
    expect(toggleFolderId([1], 2)).toEqual([1, 2]);
    expect(toggleFolderId(null, 2)).toEqual([2]);
  });
  it("removes a folder when present, comparing ids as strings", () => {
    expect(toggleFolderId([1, 2], "2")).toEqual([1]);
  });
  it("never duplicates and never mutates", () => {
    const cur = [1, 2];
    expect(setFolderMembership(cur, 2, true)).toEqual([1, 2]);
    expect(setFolderMembership(cur, 3, false)).toEqual([1, 2]);
    expect(cur).toEqual([1, 2]);
  });
  it("inFolder handles empty input", () => {
    expect(inFolder(undefined, 1)).toBe(false);
    expect(inFolder([5], "5")).toBe(true);
  });
  it("counts meetings per folder and skips private ones", () => {
    const c = folderCounts([
      { folder_ids: [1, 2] },
      { folder_ids: [1] },
      { folder_ids: [1], is_private: true },
      { folder_ids: null },
    ]);
    expect(c.get("1")).toBe(2);
    expect(c.get("2")).toBe(1);
    expect(c.get("3")).toBeUndefined();
  });
});
