// "Setup finished" lives in this browser's localStorage. The wizard banner shows until it is set.
const KEY = "setup.done";
export const setupDone = () => typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1";
export const setSetupDone = (done: boolean) => {
  if (done) window.localStorage.setItem(KEY, "1");
  else window.localStorage.removeItem(KEY);
  window.dispatchEvent(new Event("setup-done"));
};
