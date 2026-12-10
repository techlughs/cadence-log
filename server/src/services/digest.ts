export interface DigestEntryInput {
    memberName: string;
    yesterdayWork: string;
    todayPlan: string;
    blockerText: string;
    blockerCategory: string;
}

function buildFallbackSummary(date: string, entries: DigestEntryInput[]): string {
    if (entries.length == 0) {
        return `No standup updates recorded for ${date}.`;
    }

    const completed = entries.map((e) => `${e.memberName} (${e.yesterdayWork})`).join(';');
    const active = entries.map((e) => `${e.memberName}: ${e.todayPlan}`).join(';');
    const blockers = entries.filter((e) => e.blockerText.trim().length > 0);
    const blockerLine =
   blockers.length > 0
      ? `Active blockers (${blockers.length}): ${blockers
          .map((b) => `${b.memberName} [${b.blockerCategory}] - ${b.blockerText}`)
          .join('; ')}.`
      : 'No blockers reported across the team.';

      return `Team Standup (${date}) - ${entries.length} check-in(s). Completed: ${completed}. Next up: ${active}. ${blockerLine}`;
}

export async function generateStandupSummary(
    date: string,
    entries: DigestEntryInput[]
): Promise<string> {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey || entries.length === 0) {
        return buildFallbackSummary(date, entries);
    }

    const formatted = entries
    .map(
        (e) =>
           `${e.memberName}: Done: ${e.yesterdayWork}. Doing: ${e.todayPlan}. Blockers: ${
          e.blockerText || 'None'
        } (${e.blockerCategory})`
    )
    .join('\n');

const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
            {
                role: 'system',
                content:
                'Summarize daily engineering standup logs into one concise, factual paragraph highlighting completed work, active focus, and unresolved blockers.',
            },
            {
                role: 'user',
                content: `Date: ${date}\n${formatted}`,
            },
        ],
    }),
});

if (!response.ok) {
    return buildFallbackSummary(date, entries);
}

const data = (await response.json()) as {
    choices?: Array<{ message?: {content?: string} }>;
};
const content = data.choices?.[0]?.message?.content?.trim();
return content && content.length > 0 ? content : buildFallbackSummary(date, entries);
}

export async function dispatchToSlack(
    webhookUrl: string | null |undefined,
    teamName: string,
    date: string,
    summaryText: string
): Promise<boolean> {
    const target = webhookUrl?.trim() || process.env.SLACK_WEBHOOK_URL?.trim();
    if (!target) {
        return false;
    }

    const response = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json'},
        body: JSON.stringify({
            text: `*${teamName} - Daily Standup (${date})*\n${summaryText})`,
        }),
    });

    return response.ok;
}