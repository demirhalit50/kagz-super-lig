import { trialByVersion, type TrialPlan, type TrialVersion } from "./trial";
self.onmessage = ({ data }: MessageEvent<{ version: TrialVersion; plan: TrialPlan }>) => {
  const { frames, events, lineups, adjustments } = trialByVersion(data.version, data.plan);
  self.postMessage({ frames, events, lineups, adjustments });
};
