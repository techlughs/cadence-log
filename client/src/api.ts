const API_BASE = 'http://localhost:4100/api';

export type BlockerCategory =
  | 'none'
  | 'code_review'
  | 'ci_cd'
  | 'api_dependency'
  | 'infrastructure'
  | 'requirements';
  
export interface AuthMember {
    id: string;
    name: string;
    email: string;
    teamId: string;
    teamName:string;
}

export interface AuthResponse {
    token: string;
    member: AuthMember;
}

export interface StandupEntry {
    id: string;
    member_id: string;
    member_name: string;
    entry_date: string;
    yesterday_work: string;
    today_plan: string;
    blocker_text: string;
    blocker_category: BlockerCategory;
    blocker_resolved: boolean;
    created_at: string;
}

export interface WeeklyProgressRow {
    memberId: string;
    memberName: string;
    checkinsCount: number;
    openBlockers: number;
    lastCheckin: string | null;
}

export interface BlockerTrendRow {
    category: BlockerCategory;
    totalCount: number;
    unresolvedCount: number;
    latestNote: string;
    lastSeen: string;
}

export interface BlockerFeedRow {
    id: string;
    member_name: string;
    entry_date: string;
    blocker_category: BlockerCategory;
    blocker_text: string;
    blocker_resolved: boolean;
}

export interface DailyDigest {
    id: string;
    digest_date: string;
    summary_text: string;
    slack_dispatched: boolean;
    created_at: string;
}

export interface WorkspaceResponse {
    date: string;
    currentMemberId: string;
    team:{
        id: string;
        name: string;
        slack_webhook_url:string | null;
    };
    members: Array<{
        id: string;
        name: string;
        email: string
    }>;
    entries: StandupEntry[];
    weeklyProgress: WeeklyProgressRow[];
    blockerTrends: BlockerTrendRow[];
    blockerFeed: BlockerFeedRow[];
    digest: DailyDigest | null;
}

async function request<T>(path: string, options:RequestInit ={},
    token?:string):Promise<T>{
        const headers: Record<string, string>={
            'Content-Type':'application/json',
            ...(options.headers as Record<string, string>),
        };
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch(`${API_BASE}${path}`, { ...options,
        headers});
        const data = await res.json();
        if(!res.ok){
            throw new Error(data.error || 'Request failed');
        }
        return data as T;
    }

    export const api = {
        register:(body: {teamName: string; name:string; email:string;
            password: string}) =>
                request<AuthResponse>('/auth/register', {
                    method: 'POST',
                    body: JSON.stringify(body),
                }),
                join:(body: { teamId: string; name: string; email: string; password: string}) =>
                    request<AuthResponse>('/auth/join', {
                        method:'POST',
                        body:JSON.stringify(body),
                    }),
                login: (body: { email: string; password: string}) =>
                    request<AuthResponse>('/auth/login', {
                        method: 'POST',
                        body: JSON.stringify(body),
                    }),
                getWorkspace: (token: string, date: string) =>
                    request<WorkspaceResponse>(`/standups/workspace?ate=${encodeURIComponent(date)}`, {}, token),
                submitEntry: (
                    token: string,
                    body: {
                        entryDate: string;
                        yesterdayWork: string;
                        todayPlan: string;
                        blockerText: string;
                        blockerCategory: BlockerCategory;
                    }
                ) =>
                    request('/standups/entries', {
                        method: 'POST',
                        body: JSON.stringify(body),
                    }, token),
                    toggleBlockerResolved: (token: string, entryId: string) =>
                        request<{ id: string; blocker_resolved: boolean }>(
                            `/standups/entries/${entryId}/resolve`,
                            { method: 'PATCH' },
                            token
                        ),
                    generateDigest :( token: string, date: string) =>
                        request<DailyDigest>('/standups/digest', {
                            method: 'POST',
                            body: JSON.stringify({ date }),
                        },
                        token
                        ),
                    updateSlackWebhook: ( token: string, slackWebhookUrl: string) =>
                        request('/standups/slack', {
                            method: 'PATCH',
                            body: JSON.stringify({ slackWebhookUrl }),
                        }, token),
    };