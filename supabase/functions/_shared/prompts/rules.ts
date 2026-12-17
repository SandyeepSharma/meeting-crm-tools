// Writing rules shared by every prompt (PRD 8.4, 10.3).

export const WRITING_RULES = `Writing rules (always follow):
- Never use the em dash character. Use a comma, a period, a colon or parentheses instead.
- Sentence case. Plain, short, concrete sentences. No filler, no hype.
- Promises and action items are written owner first: "You will send the proposal", "Lalitha will share the brochures". "You" is the CRM user.
- Never invent dates. Only give a date when the speaker said one or a relative day you can resolve from the meeting date ("tomorrow", "Friday"). Otherwise use null.
- Quotes stay in the original language exactly as spoken. When the quote is not English, add the English after it in brackets, for example: "kal tak bhej dunga" [I will send it by tomorrow].
- Keep money in the spoken currency. Indian numbers: "1 lakh" = 100000, "4 lakh" = 400000, "3.5 lakh" = 350000, "1 crore" = 10000000, "50k" = 50000. Rs, INR and rupees mean currency INR.
- Timestamps are seconds from the start of the call, taken from the [mm:ss] marks in the transcript.`;

export const TRANSCRIPT_NOTES = `About the transcript:
- It comes from Wispr Flow. Lines look like "[mm:ss] Name: text". Calls are often Hinglish (Hindi and English mixed).
- Speaker labels can be wrong. Judge who said what from context when a label does not fit.
- The CRM user is the person marked "(you)" in the speaker list.`;
