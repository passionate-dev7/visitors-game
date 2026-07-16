import { context, reddit } from "@devvit/web/server";

export const createPost = async () => {
  const subredditName = context.subredditName;
  if (!subredditName) throw new Error("createPost: missing context.subredditName");
  return await reddit.submitCustomPost({
    title: "VISITORS: set out bait, see who wanders in tonight",
    entry: "default",
    subredditName,
    textFallback: {
      text: "VISITORS: set bait overnight. Photograph visitors. Chase rares across gardens.",
    },
  });
};
