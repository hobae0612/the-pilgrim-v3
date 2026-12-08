import type { CosmeticVariant, ItemCatalogEntry } from '@pilgrim/types';

export const REWARD_CONFIG_VERSION = 1;

export const ITEM_CATALOG_V1: readonly ItemCatalogEntry[] = [
  {
    id: 'GEN_TRAVELER_CLOAK',
    sourceBookId: 'GEN',
    slot: 'CLOAK_BAG',
    nameKo: '약속의 들판 망토',
    descriptionKo: '어스름한 모래색과 이끼색이 어우러진 순례 겉옷입니다.',
  },
  {
    id: 'MOSES_STAFF',
    sourceBookId: 'EXO',
    slot: 'STAFF',
    nameKo: '광야의 지팡이',
    descriptionKo: '마디 진 단단한 나무로 깎은 순례자의 지팡이입니다.',
  },
  {
    id: 'JOS_CROSSING_BOOTS',
    sourceBookId: 'JOS',
    slot: 'BOOTS',
    nameKo: '요단 가죽 신발',
    descriptionKo: '물가를 건너는 튼튼한 갈색 가죽 순례 신발입니다.',
  },
  {
    id: 'PSA_DAWN_HARP_BAG',
    sourceBookId: 'PSA',
    slot: 'CLOAK_BAG',
    nameKo: '새벽의 시편 배낭',
    descriptionKo: '작은 수금 장식이 달린 천 순례 배낭입니다.',
  },
  {
    id: 'PRO_WISDOM_LAMP',
    sourceBookId: 'PRO',
    slot: 'LAMP',
    nameKo: '지혜의 황동 등불',
    descriptionKo: '따뜻한 호박색 불빛을 밝히는 황동 손등불입니다.',
  },
  {
    id: 'ISA_WATCHMAN_CLOAK',
    sourceBookId: 'ISA',
    slot: 'CLOAK_BAG',
    nameKo: '파수꾼의 외투',
    descriptionKo: '산바람을 막아 주는 짙은 숲색 후드 망토입니다.',
  },
  {
    id: 'DAN_IRON_LAMP',
    sourceBookId: 'DAN',
    slot: 'LAMP',
    nameKo: '창가의 밤등불',
    descriptionKo: '사각형 격자 틀을 가진 은은한 밤등불입니다.',
  },
  {
    id: 'JON_SEA_BOOTS',
    sourceBookId: 'JON',
    slot: 'BOOTS',
    nameKo: '항해자의 장화',
    descriptionKo: '비와 물결을 견디는 접이식 긴 순례 장화입니다.',
  },
  {
    id: 'MAT_MOUNTAIN_STAFF',
    sourceBookId: 'MAT',
    slot: 'STAFF',
    nameKo: '산상 지팡이',
    descriptionKo: '둥근 손잡이가 달린 참나무 순례 지팡이입니다.',
  },
  {
    id: 'LUK_SAMARITAN_BAG',
    sourceBookId: 'LUK',
    slot: 'CLOAK_BAG',
    nameKo: '길 위의 구급 배낭',
    descriptionKo: '작은 올리브 기름병이 꽂힌 가죽 숄더백입니다.',
  },
  {
    id: 'JHN_LIVING_LAMP',
    sourceBookId: 'JHN',
    slot: 'LAMP',
    nameKo: '말씀의 빛 등불',
    descriptionKo: '맑고 밝은 빛이 뻗는 유리 등불입니다.',
  },
  {
    id: 'ACT_WITNESS_BOOTS',
    sourceBookId: 'ACT',
    slot: 'BOOTS',
    nameKo: '땅끝의 순례 신발',
    descriptionKo: '먼 길을 걷기 위한 끈 매는 여행자 신발입니다.',
  },
  {
    id: 'ROM_PEACE_STAFF',
    sourceBookId: 'ROM',
    slot: 'STAFF',
    nameKo: '화평의 지팡이',
    descriptionKo: '결이 고운 올리브나무 순례 지팡이입니다.',
  },
  {
    id: 'REV_MORNING_LAMP',
    sourceBookId: 'REV',
    slot: 'LAMP',
    nameKo: '새벽별 등불',
    descriptionKo: '별 모양 창을 가진 황금빛 등불입니다.',
  },
] as const;

export interface CosmeticUpgradeTier {
  minCompletions: number;
  level: 1 | 2 | 3 | 4 | 5;
  variant: CosmeticVariant;
  labelKo: string;
}

export const COSMETIC_UPGRADE_TIERS: readonly CosmeticUpgradeTier[] = [
  { minCompletions: 10, level: 5, variant: 'DAWN_CROWN', labelKo: '새벽빛 림라이트 (10회차+)' },
  { minCompletions: 5, level: 4, variant: 'HERITAGE', labelKo: '고전 순례 문양 (5회차+)' },
  { minCompletions: 3, level: 3, variant: 'GLOW_ACCENT', labelKo: '따뜻한 호박빛 강조 (3회차+)' },
  { minCompletions: 2, level: 2, variant: 'TRIMMED', labelKo: '금속 테두리 장식 (2회차+)' },
  { minCompletions: 1, level: 1, variant: 'BASE', labelKo: '기본 형태 (1회차)' },
] as const;
