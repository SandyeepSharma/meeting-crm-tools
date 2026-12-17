import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RemoveDialog } from "./AccountSection";

describe("RemoveDialog", () => {
  it("keeps the button disabled until DELETE is typed exactly", async () => {
    const onConfirm = vi.fn();
    const screen = await render(<RemoveDialog open onOpenChange={() => undefined} onConfirm={onConfirm} />);
    const button = screen.getByRole("button", { name: "Remove everything" });
    await expect.element(button).toBeDisabled();
    const input = screen.getByRole("textbox", { name: "Type DELETE to confirm" });
    await userEvent.fill(input, "delete");
    await expect.element(button).toBeDisabled();
    await userEvent.fill(input, "DELETE");
    await expect.element(button).toBeEnabled();
    await button.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
