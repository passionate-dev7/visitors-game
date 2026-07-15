import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'VISITORS — set out bait, see who wanders in tonight',
  });
};
