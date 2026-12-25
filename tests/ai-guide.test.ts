import { AI_APPS, GUIDE_STEPS, SKILL_URL, savedStep } from "../src/ai-guide/guide";
import { eq } from "./check";

console.log("the guide is for any AI app");
const PROVIDERS = /claude|anthropic|chatgpt|openai|gemini|google|copilot(?!\.com)|mistral/i;
for (const step of GUIDE_STEPS) {
  eq(`"${step.title}" names no provider`, PROVIDERS.test(JSON.stringify(step)), false);
}
for (const app of AI_APPS) {
  eq(`${app.name} has exact clicks only for steps there are`, Object.keys(app.clicks).every((id) => GUIDE_STEPS.some((s) => s.id === id)), true);
  eq(`${app.name}'s links are https`, Object.values(app.clicks).every((c) => !c?.url || c.url.startsWith("https://")), true);
}
eq("the skill comes from the latest release", SKILL_URL, "https://github.com/suriya-xd/Noty/releases/latest/download/noetic-skill.zip");

console.log("coming back to the guide");
eq("starts with the notice", savedStep(null), 0);
eq("goes on where it was", savedStep("2"), 2);
eq("something unreadable starts over", [savedStep("x"), savedStep("-1"), savedStep("99"), savedStep("1.5")], [0, 0, 0, 0]);
