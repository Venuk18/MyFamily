# MyAI Companion and family bonding

## Answer for judges

MyAI Companion helps families turn conversation into shared time. It can proactively suggest a short activity in a private assistant conversation, help organize a game or activity after the user accepts, and help a family member send a personal message by speaking in their own language. The person reviews the recipient and message before sending.

Our hypothesis is that reducing the effort of reaching out and finding something to do together can encourage more frequent, meaningful contact across generations. We have not yet measured an improvement in relationship quality.

## Demonstration

1. In a family account, enable proactive suggestions in assistant preferences and set appropriate quiet hours. For the in-process scheduler, set `ENABLE_PROACTIVE_SCHEDULER=true` on the backend, or configure the existing scheduled-run endpoint with its cron secret. The scheduler delivers eligible suggestions to the member's assistant conversation. Delivery depends on the scheduler running, eligibility, and cooldowns.
2. Open a delivered activity suggestion and choose **Try it**. Show the proposed activity or game and the confirmation step. Invite family members where supported and show their participation in the activity or game.
3. Open **Message family**. Speak or type a request such as a Telugu request to message Rajesh about a Sunday visit. Prepare the message, check the selected family member and text, and choose **Send message**. Open Messages in the recipient's account to verify delivery.
4. Explain that speech recognition and AI interpretation depend on the configured speech and AI services. Names or unclear requests may need correction. Read aloud depends on browser speech support.

## How to evaluate the hypothesis

With informed consent, compare a baseline period with a pilot period and report the sample size and time window. Track the proportion of delivered suggestions accepted, activities with two or more participating family members, repeat shared activities, and messages that receive a reply. Ask participants whether they felt more connected and whether voice controls were easy to use. Review results by age group only with consent and sufficient privacy protection. Avoid treating message counts alone as evidence of stronger relationships.

## Boundaries

Proactive suggestions are opt-in and respect quiet hours, pauses, and delivery limits. A drafted private message is sent only after the user confirms. The assistant should ask for clarification when a recipient is ambiguous. Test speech recognition and name matching with native speakers before claiming language coverage.
