# PaperPhodo daily posting queue

Zapier workflow "PaperPhodo Daily Posting Queue" (private): https://zapier.com/workflow/01a288f8-b52c-76b5-8b2c-d322d8c59e1d

- Runs every day at 7:30 PM IST (Schedule by Zapier).
- Looks up today's IST date in `lib/queue.ts`. If an entry exists, it posts that video to:
  YouTube Shorts (public, Education, Hindi), Instagram Reels (@paperphodo.official) and the PaperPhodo Facebook Page.
- No entry for today: the run skips, and nothing is posted.
- To add videos: put the 9:16 MP4 under `shorts/`, add a dated entry to `lib/queue.ts`, then republish the workflow.
- Test without posting: run the workflow with input `{"checkOnly": true}`.
