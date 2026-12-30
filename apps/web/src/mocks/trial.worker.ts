import { trialMatch, type TrialPlan } from "./trial";
self.onmessage = ({ data }: MessageEvent<{ tactical: boolean; plan: TrialPlan }>) => {
  const { frames, events, lineups, adjustments } = trialMatch(data.tactical, data.plan);
  self.postMessage({ frames, events, lineups, adjustments });
};
