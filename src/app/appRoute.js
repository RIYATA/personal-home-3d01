export function resolveAppRoute(search = "") {
  const level = new URLSearchParams(search).get("level");
  if (level === "grass") return "grassLab";
  if (level === "witch") return "witchTrial";
  return "storybook";
}
