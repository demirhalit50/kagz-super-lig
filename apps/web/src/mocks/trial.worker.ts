import { trialMatch, type TrialPlan, type TrialVersion } from "./trial";
self.onmessage = ({ data }: MessageEvent<{ version: TrialVersion; plan: TrialPlan }>) => {
  const { frames, events, lineups, adjustments } = trialMatch(
    data.version !== "classic",
    data.plan,
    data.version === "v54",
  );
  self.postMessage({ frames, events, lineups, adjustments });
};
