/**
 * 홈 '나의 누적 학습 시간' 달성 구간 (대표 12/2).
 * 메시지가 확정된 구간만 MILESTONES 에 둔다. 새 구간은 이 배열에 한 줄 추가하면 카드·달성 기록·꽃가루에 모두 반영됨.
 * 35시간 뒤 메시지는 아직 없음 — 임의로 만들지 않는다. 장기 목표는 LONG_GOAL_HOURS (메시지 없음, '다음 목표'로만 보임).
 */
export const MILESTONES: { hours: number; message: string }[] = [
  { hours: 1, message: '시작이 반! 모국어가 아닌 언어로 1시간 동안 대화를 나누셨어요. 정말 대단합니다👏👏' },
  { hours: 3, message: '벌써 3시간이나 영어로 대화하셨네요! 나 자신을 마구 칭찬해 주세요.' },
  { hours: 5, message: '영어가 조금씩 일상의 일부가 되어가고 있어요. 이제부터 꾸준함의 효과를 느끼기 시작할 때예요!' },
  { hours: 10, message: '벌써 10시간을 넘기셨어요🔥 바쁜 일상 속에서도 틈을 내어 영어 공부를 챙기시다니! 그 꾸준함, 정말 대단합니다.👍' },
  { hours: 15, message: '오롯이 영어로 듣고 말한 시간이 벌써 15시간을 넘었네요. 너무 대단하지 않나요?! 👏👏 Keep it up!' },
  { hours: 20, message: '요즘 많이 바쁘시죠? 일상에서 자신의 몫을 멋지게 해내면서도 영어를 놓지 않은 우리 수강생님의 노력이 대단해요. 20시간 달성을 축하합니다!' },
  { hours: 25, message: '외국인이 한국어로 25시간 넘게 대화를 나눴다고 생각해 보세요. 참 대단하죠? 우리 수강생님도 마찬가지예요. 장하디장한 나 자신을 칭찬해 주세요.' },
  { hours: 30, message: '순수 영어 학습 시간이 벌써 30시간을 넘었어요! 처음 시작했던 날부터 지금까지, 정말 멀리 왔어요. 모국어가 아니기에 쉽지 않은 시간이었을 텐데, 그럼에도 자신의 성장을 위해 꾸준히 시간을 투자한 우리 수강생님, 정말 멋져요!👍' },
  { hours: 35, message: 'Only 영어로 듣고 말한 시간이 벌써 35시간을 넘었어요!🫢🫢 일상 대화까지 필요한 350시간의 10%를 지나셨습니다! 지금처럼 꾸준히 가 봐요🔥' },
];
export const LONG_GOAL_HOURS = 350;
/** 1시간 미만 (기존 문구) */
export const START_MESSAGE = '영어 공부에는 비법이 없고 꾸준히 접할수록 늘어요. 벌써 이만큼이나 쌓였어요🔥';

/** '2시간 40분' · '3시간' · '20분' (keepBoth: 0분이어도 '0시간 0분' — 누적 숫자용) */
export function hm(min: number, keepBoth = false): string {
  const h = Math.floor(min / 60), m = min % 60;
  if (keepBoth || (h > 0 && m > 0)) return `${h}시간 ${m}분`;
  return h > 0 ? `${h}시간` : `${m}분`;
}

export type LearnedView = {
  /** 달성한 구간, 최신이 앞 */
  achieved: { hours: number; message: string }[];
  /** 카드 문구: 가장 최근 달성 구간 메시지, 없으면 기존 문구 */
  message: string;
  /** 다음 목표(시간) · 남은 분. 350시간도 넘으면 null */
  next: { hours: number; leftMin: number } | null;
  /** 진행률 0~1 (누적 ÷ 다음 목표) */
  progress: number;
};

export function learnedView(minutes: number): LearnedView {
  const min = Math.max(0, Math.floor(minutes));
  const achieved = MILESTONES.filter((x) => min >= x.hours * 60).reverse();
  const goals = [...MILESTONES.map((x) => x.hours), LONG_GOAL_HOURS];
  const nextH = goals.find((h) => min < h * 60);
  return {
    achieved,
    message: achieved[0]?.message ?? START_MESSAGE,
    next: nextH === undefined ? null : { hours: nextH, leftMin: nextH * 60 - min },
    progress: nextH === undefined ? 1 : min / (nextH * 60),
  };
}

/** 꽃가루를 띄울지: 지난번 축하 뒤(celebratedMin) 새로 넘은 구간이 있으면 true */
export function shouldCelebrate(minutes: number, celebratedMin: number): boolean {
  return MILESTONES.some((x) => x.hours * 60 > celebratedMin && x.hours * 60 <= minutes);
}
