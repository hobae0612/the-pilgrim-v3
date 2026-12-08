import type { ChurchDto } from '@pilgrim/types';

export interface RankingConfig {
  formulaVersion: string;
  activeSeasonId: string;
  seasonDays: number;
  minActiveDaysForEligibility: number;
  minParticipantsForPublicVisibility: number;
  churchChangeCooldownDays: number;
  dailyUnitCapPerUser: number;
  targetDailyChaptersPerParticipant: number;
  seasonGoalUnitsPerParticipant: number;
  weights: {
    participation: number;
    readingVolume: number;
    consistency: number;
    goalAchievement: number;
  };
}

export const DEFAULT_RANKING_CONFIG: RankingConfig = {
  formulaVersion: 'RANKING_V1',
  activeSeasonId: '2026-Q4',
  seasonDays: 90,
  minActiveDaysForEligibility: 3,
  minParticipantsForPublicVisibility: 5,
  churchChangeCooldownDays: 30,
  dailyUnitCapPerUser: 5,
  targetDailyChaptersPerParticipant: 3,
  seasonGoalUnitsPerParticipant: 30,
  weights: {
    participation: 0.4,
    readingVolume: 0.3,
    consistency: 0.2,
    goalAchievement: 0.1,
  },
};

export interface PilgrimageMilestoneConfig {
  minCompletedRounds: number;
  id: string;
  titleKo: string;
  descriptionKo: string;
}

/**
 * §18.3 반복 통독·계승·초월 기념 칭호 (설정 기반 — 랭킹 가중치나 신앙 우열과 무관)
 */
export const PILGRIMAGE_MILESTONE_TITLES: readonly PilgrimageMilestoneConfig[] = [
  {
    minCompletedRounds: 10,
    id: 'ROUND_10_ETERNAL_DAWN',
    titleKo: '열 번째 여명의 증인',
    descriptionKo: '열 번의 성경 순례 완독을 기념하는 칭호입니다.',
  },
  {
    minCompletedRounds: 5,
    id: 'ROUND_5_MORNING_STAR',
    titleKo: '다섯 걸음의 새별',
    descriptionKo: '다섯 번의 성경 순례 완독을 기념하는 칭호입니다.',
  },
  {
    minCompletedRounds: 3,
    id: 'ROUND_3_STEADFAST',
    titleKo: '세 번의 순례자',
    descriptionKo: '세 번의 성경 순례 완독을 기념하는 칭호입니다.',
  },
  {
    minCompletedRounds: 2,
    id: 'ROUND_2_INHERITOR',
    titleKo: '계승의 발걸음',
    descriptionKo: '두 번의 성경 순례 완독을 기념하는 칭호입니다.',
  },
  {
    minCompletedRounds: 1,
    id: 'ROUND_1_PILGRIM',
    titleKo: '첫 완독 순례자',
    descriptionKo: '첫 성경 순례 완독을 기념하는 칭호입니다.',
  },
] as const;

/**
 * 베타 기본 공개 교회 디렉터리 시드 (교인 인증이나 사적 정보 없음)
 */
export const DEFAULT_SEED_CHURCHES: readonly ChurchDto[] = [
  {
    schemaVersion: 1,
    id: 'seoul-dawn-gate',
    name: '새벽문교회',
    regionCode: 'SEOUL',
    regionLabel: '서울 종로구',
    publicAddress: '서울특별시 종로구 새문안로 일대',
    sourceReference: 'PUBLIC_DIRECTORY_BETA_SEED',
    status: 'ACTIVE',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  {
    schemaVersion: 1,
    id: 'gyeonggi-olive-hill',
    name: '감람산언덕교회',
    regionCode: 'GYEONGGI',
    regionLabel: '경기 성남시',
    publicAddress: '경기도 성남시 분당구 정자로 일대',
    sourceReference: 'PUBLIC_DIRECTORY_BETA_SEED',
    status: 'ACTIVE',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  {
    schemaVersion: 1,
    id: 'busan-harbor-light',
    name: '항구등불교회',
    regionCode: 'BUSAN',
    regionLabel: '부산 수영구',
    publicAddress: '부산광역시 수영구 광안해변로 일대',
    sourceReference: 'PUBLIC_DIRECTORY_BETA_SEED',
    status: 'ACTIVE',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  {
    schemaVersion: 1,
    id: 'daejeon-plain-way',
    name: '평원길교회',
    regionCode: 'DAEJEON',
    regionLabel: '대전 서구',
    publicAddress: '대전광역시 서구 둔산로 일대',
    sourceReference: 'PUBLIC_DIRECTORY_BETA_SEED',
    status: 'ACTIVE',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  {
    schemaVersion: 1,
    id: 'gwangju-stream-hope',
    name: '시냇물소망교회',
    regionCode: 'GWANGJU',
    regionLabel: '광주 동구',
    publicAddress: '광주광역시 동구 무등로 일대',
    sourceReference: 'PUBLIC_DIRECTORY_BETA_SEED',
    status: 'ACTIVE',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
];
