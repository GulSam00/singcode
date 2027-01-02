/**
 * 전체 점검(ky-audit)에서 "틀림 의심"으로 나온 기존 금영 번호를 고치는 순서를 정한다. 순수 함수.
 *
 * 규칙 (2026-12-29 코디네이터 제안, sham 님 지적 "목록만 남기면 어떻게 고치냐"에 대한 답)
 *   1. 맞는 번호를 kysing에서 확인했으면 → 새 번호로 교체(replace)
 *   2. 맞는 번호를 못 찾았으면 → 번호를 비움(clear)
 *   3. 조회 실패·판정 애매, 또는 새 번호를 계획 밖의 다른 곡이 가지고 있어 풀리지 않으면 → 그대로 둠(keep)
 *
 * num_ky에는 unique 제약(songs_num_ky_key)이 있다. 두 곡이 서로 번호가 뒤바뀌었으면(A=B의 번호, B=A의 번호)
 * 한 곡씩 바꾸면 중복으로 실패한다. 그래서 먼저 바꿀 곡의 옛 번호를 모두 비운 뒤(clear 단계) 새 번호를 넣는다(assign 단계).
 * 새 번호의 주인이 이번 계획에서 번호를 비울 곡이면 풀리는 것으로 보고, 주인이 그대로 남으면(keep) 이 곡도 keep이다.
 * 한 곡이 keep으로 바뀌면 그 곡의 옛 번호가 안 비워지므로, 그 번호를 받으려던 곡도 다시 keep이 된다 — 바뀌는 게 없을 때까지 반복한다.
 */
import { compareTitles } from './songMatchPrecheck';

export type KyFixFinding =
  | { kind: 'replace'; newNo: string }
  | { kind: 'clear' }
  | { kind: 'keep'; reason: string };

export interface KyFixInput {
  songId: string;
  /** 점검 때 확인한 옛 번호. 지금 DB 값과 다르면(그 사이 누가 바꿨으면) 손대지 않는다 */
  oldNo: string;
  finding: KyFixFinding;
}

export type KyFixDecision =
  | { songId: string; oldNo: string; action: 'replace'; newNo: string }
  | { songId: string; oldNo: string; action: 'clear' }
  | { songId: string; oldNo: string; action: 'keep'; reason: string };

export interface KyFixPlan {
  decisions: KyFixDecision[];
  /** 1단계: 이 곡들의 num_ky를 비운다(replace·clear 모두) */
  clearIds: string[];
  /** 2단계: 비운 뒤 새 번호를 넣는다 */
  assigns: { songId: string; newNo: string }[];
}

/**
 * @param currentBySong 곡 id → 지금 DB의 num_ky
 * @param ownerByNumber 번호 → 지금 그 번호를 가진 곡 id (DB 전체)
 */
export const planKyFix = (
  inputs: readonly KyFixInput[],
  currentBySong: ReadonlyMap<string, string | null>,
  ownerByNumber: ReadonlyMap<string, string>,
): KyFixPlan => {
  const decisions = new Map<string, KyFixDecision>();
  const claimed = new Map<string, string>(); // 새 번호 → 받을 곡 (같은 번호를 두 곡이 받지 않게)

  for (const input of inputs) {
    const { songId, oldNo, finding } = input;
    if (decisions.has(songId)) continue; // 같은 곡이 두 번 오면 앞의 것만

    const current = currentBySong.get(songId);
    if (current === undefined) {
      decisions.set(songId, { songId, oldNo, action: 'keep', reason: '곡이 DB에 없음' });
      continue;
    }
    if ((current ?? '') !== oldNo) {
      decisions.set(songId, {
        songId,
        oldNo,
        action: 'keep',
        reason: `점검 뒤 번호가 바뀜(지금 ${current ?? '없음'})`,
      });
      continue;
    }

    switch (finding.kind) {
      case 'keep':
        decisions.set(songId, { songId, oldNo, action: 'keep', reason: finding.reason });
        break;
      case 'clear':
        decisions.set(songId, { songId, oldNo, action: 'clear' });
        break;
      case 'replace': {
        if (finding.newNo === oldNo) {
          decisions.set(songId, {
            songId,
            oldNo,
            action: 'keep',
            reason: '새 번호가 옛 번호와 같음',
          });
          break;
        }
        const other = claimed.get(finding.newNo);
        if (other) {
          decisions.set(songId, {
            songId,
            oldNo,
            action: 'keep',
            reason: `새 번호 ${finding.newNo}를 다른 곡도 받으려 함`,
          });
          break;
        }
        claimed.set(finding.newNo, songId);
        decisions.set(songId, { songId, oldNo, action: 'replace', newNo: finding.newNo });
        break;
      }
    }
  }

  // 새 번호의 지금 주인이 번호를 비우지 않는 곡이면 풀리지 않는다. keep이 퍼질 수 있어 고정점까지 반복한다.
  const clears = (id: string) => {
    const decision = decisions.get(id);
    return decision !== undefined && decision.action !== 'keep';
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const decision of decisions.values()) {
      if (decision.action !== 'replace') continue;
      const owner = ownerByNumber.get(decision.newNo);
      if (owner && owner !== decision.songId && !clears(owner)) {
        decisions.set(decision.songId, {
          songId: decision.songId,
          oldNo: decision.oldNo,
          action: 'keep',
          reason: `새 번호 ${decision.newNo}를 다른 곡이 가지고 있음`,
        });
        changed = true;
      }
    }
  }

  const list = [...decisions.values()];
  return {
    decisions: list,
    clearIds: list.filter(d => d.action !== 'keep').map(d => d.songId),
    assigns: list.flatMap(d =>
      d.action === 'replace' ? [{ songId: d.songId, newNo: d.newNo }] : [],
    ),
  };
};

/** 되돌리기 한 줄: 수정 기록(fix-log)에서 읽는다 */
export interface KyFixLogEntry {
  songId: string;
  oldNo: string;
  /** 비웠으면 null */
  newNo: string | null;
}

/**
 * 수정 기록대로 되돌리는 순서. 지금 값이 수정 때 넣은 값과 같은 곡만 되돌린다(그 뒤 다른 배치가 바꿨으면 건드리지 않음).
 * 수정과 같은 이유로 먼저 모두 비우고 옛 번호를 넣는다. 옛 번호를 그 사이 다른 곡이 가져갔으면 그 곡은 비운 채로 남고 skipped에 든다.
 */
export const planKyRevert = (
  entries: readonly KyFixLogEntry[],
  currentBySong: ReadonlyMap<string, string | null>,
  ownerByNumber: ReadonlyMap<string, string>,
): {
  clearIds: string[];
  assigns: { songId: string; newNo: string }[];
  skipped: { songId: string; reason: string }[];
} => {
  const skipped: { songId: string; reason: string }[] = [];
  const targets = entries.filter(entry => {
    const current = currentBySong.get(entry.songId);
    if (current === undefined) {
      skipped.push({ songId: entry.songId, reason: '곡이 DB에 없음' });
      return false;
    }
    if ((current ?? null) !== entry.newNo) {
      skipped.push({
        songId: entry.songId,
        reason: `수정 뒤 번호가 또 바뀜(지금 ${current ?? '없음'})`,
      });
      return false;
    }
    return true;
  });

  const reverting = new Set(targets.map(entry => entry.songId));
  const assigns = targets.flatMap(entry => {
    const owner = ownerByNumber.get(entry.oldNo);
    if (owner && !reverting.has(owner)) {
      skipped.push({
        songId: entry.songId,
        reason: `옛 번호 ${entry.oldNo}를 다른 곡이 가지고 있음`,
      });
      return [];
    }
    return [{ songId: entry.songId, newNo: entry.oldNo }];
  });
  const assigned = new Set(assigns.map(a => a.songId));

  return {
    // 옛 번호를 못 넣는 곡은 비우지도 않는다(지금 값 유지)
    clearIds: targets
      .filter(entry => assigned.has(entry.songId) && entry.newNo !== null)
      .map(e => e.songId),
    assigns,
    skipped,
  };
};

// ── 파일 읽기(순수 함수) ─────────────────────────────────────────

/** toTsv로 쓴 파일을 행 배열로. 첫 줄(머리글)은 뺀다. 빈 줄은 무시한다. */
export const parseTsvBody = (text: string): string[][] =>
  text
    .split('\n')
    .slice(1)
    .filter(line => line.trim().length > 0)
    .map(line => line.split('\t'));

/** 같은 곡이 여러 줄이면(이어 하기로 다시 본 곡) 마지막 줄을 쓴다. 순서는 처음 나온 순서. */
export const latestBySong = <T extends { songId: string }>(rows: readonly T[]): T[] => {
  const latest = new Map<string, T>();
  for (const row of rows) {
    latest.delete(row.songId);
    latest.set(row.songId, row);
  }
  return [...latest.values()];
};

/** 점검 결과(ky-audit results.tsv)에서 "틀림 의심"인 기존 번호 */
export interface KyAuditMismatch {
  songId: string;
  title: string;
  artist: string;
  oldNo: string;
  /** kysing에서 그 번호로 뜬 곡 "제목 / 가수" */
  kyLabel: string;
}

export const AUDIT_MISMATCH_LABEL = '틀림 의심';

/** results.tsv 열: 종류, 결과, 곡 id, 제목, 가수, DB 금영 번호, 금영 표기, 새 번호, 근거, 저장 */
export const pickAuditMismatches = (rows: readonly (readonly string[])[]): KyAuditMismatch[] =>
  latestBySong(
    rows.flatMap(row => {
      const [, result, songId, title, artist, oldNo, kyLabel] = row;
      if (result !== AUDIT_MISMATCH_LABEL || !songId || !oldNo) return [];
      return [{ songId, title: title ?? '', artist: artist ?? '', oldNo, kyLabel: kyLabel ?? '' }];
    }),
  );

/**
 * 틀림 의심인데 금영 쪽 제목이 TJ 제목과 같은(equal/alt) 곡인가.
 * 점검은 manana 값으로 판정해, 가수 이름이 잘리면("염따" → "염") 같은 곡도 틀림으로 나온다(2027-01-01 점검: 835곡 중 약 350곡).
 * plan에서 이 곡들을 빼면(KY_FIX_SKIP_SAME_TITLE) 진짜 틀린 곡에 시간을 쓴다. 같은 제목의 다른 가수 곡은 놓칠 수 있다.
 */
export const isSameTitleMismatch = (m: Pick<KyAuditMismatch, 'title' | 'kyLabel'>): boolean => {
  const kyTitle = m.kyLabel.split(' / ')[0]?.trim() ?? '';
  if (!kyTitle) return false;
  const relation = compareTitles(m.title, kyTitle);
  return relation === 'equal' || relation === 'alt';
};

export const FIX_PLAN_HEADER = [
  '곡 id',
  '제목',
  '가수',
  '옛 번호',
  '옛 번호 금영 표기',
  '판정',
  '새 번호',
  '새 번호 금영 표기',
  '근거',
] as const;

export const FIX_LABEL = { replace: '교체', clear: '비움', keep: '보류' } as const;

/** fix-plan.tsv 한 줄 → 수정 입력. 모르는 판정은 버린다. */
export const parseFixPlanRows = (rows: readonly (readonly string[])[]): KyFixInput[] =>
  latestBySong(
    rows.flatMap((row): KyFixInput[] => {
      const [songId, , , oldNo, , label, newNo, , reason] = row;
      if (!songId || !oldNo) return [];
      if (label === FIX_LABEL.replace && newNo) {
        return [{ songId, oldNo, finding: { kind: 'replace', newNo } }];
      }
      if (label === FIX_LABEL.clear) return [{ songId, oldNo, finding: { kind: 'clear' } }];
      if (label === FIX_LABEL.keep) {
        return [{ songId, oldNo, finding: { kind: 'keep', reason: reason || '보류' } }];
      }
      return [];
    }),
  );

export const FIX_LOG_HEADER = ['시각', '곡 id', '옛 번호', '바꾼 뒤 번호', '동작'] as const;

/** fix-log.tsv → 곡마다 마지막 상태. 비우기만 되고 넣기가 실패한 곡은 바꾼 뒤 번호가 null이다. */
export const parseFixLogRows = (rows: readonly (readonly string[])[]): KyFixLogEntry[] =>
  latestBySong(
    rows.flatMap((row): KyFixLogEntry[] => {
      const [, songId, oldNo, after] = row;
      if (!songId || !oldNo) return [];
      return [{ songId, oldNo, newNo: after ? after : null }];
    }),
  );

// ── 빈 번호 채우기(점검 미리보기 결과 그대로 저장) ───────────────────

/** 점검 결과에서 번호 없는 곡에 찾은 번호(종류 candidate·filled_rule, 결과 "저장 예정") */
export interface KyAuditFill {
  songId: string;
  newNo: string;
}

export const AUDIT_FILL_LABEL = '저장 예정';

export const pickAuditFills = (rows: readonly (readonly string[])[]): KyAuditFill[] =>
  latestBySong(
    rows.flatMap(row => {
      const [kind, result, songId, , , , , newNo] = row;
      if (kind !== 'candidate' && kind !== 'filled_rule') return [];
      if (result !== AUDIT_FILL_LABEL || !songId || !newNo) return [];
      return [{ songId, newNo }];
    }),
  );

/**
 * 저장할 곡을 고른다. 미리보기 뒤에 DB가 바뀌었을 수 있어 지금 값으로 다시 거른다.
 *   - 그 사이 번호가 채워진 곡, DB에 없는 곡은 건너뜀
 *   - 번호를 이미 다른 곡이 가졌거나, 목록 안에서 앞 곡이 먼저 받은 번호는 건너뜀(unique 제약)
 */
export const planKyFill = (
  fills: readonly KyAuditFill[],
  currentBySong: ReadonlyMap<string, string | null>,
  ownerByNumber: ReadonlyMap<string, string>,
): { saves: KyAuditFill[]; skipped: { songId: string; reason: string }[] } => {
  const saves: KyAuditFill[] = [];
  const skipped: { songId: string; reason: string }[] = [];
  const taken = new Set<string>();
  for (const fill of fills) {
    const current = currentBySong.get(fill.songId);
    const owner = ownerByNumber.get(fill.newNo);
    const reason =
      current === undefined
        ? '곡이 DB에 없음'
        : current !== null
          ? `그 사이 번호가 채워짐(${current})`
          : owner && owner !== fill.songId
            ? `번호 ${fill.newNo}를 다른 곡이 가지고 있음`
            : taken.has(fill.newNo)
              ? `번호 ${fill.newNo}를 목록의 다른 곡이 먼저 받음`
              : null;
    if (reason) {
      skipped.push({ songId: fill.songId, reason });
      continue;
    }
    taken.add(fill.newNo);
    saves.push(fill);
  }
  return { saves, skipped };
};
