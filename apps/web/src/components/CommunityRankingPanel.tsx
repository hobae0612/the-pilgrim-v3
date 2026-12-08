import { DEFAULT_RANKING_CONFIG } from '@pilgrim/config';
import type { PublicRankingListResponse } from '@pilgrim/types';
import { PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';

export function CommunityRankingPanel() {
  const [data, setData] = useState<PublicRankingListResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(
          `/v1/rankings/${encodeURIComponent(DEFAULT_RANKING_CONFIG.activeSeasonId)}`,
        );
        if (!res.ok || !active) {
          return;
        }
        const json = (await res.json()) as PublicRankingListResponse;
        if (active) {
          setData(json);
        }
      } catch {
        // fallback cleanly when API unavailable
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <PilgrimCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4" style={{ color: 'var(--ochre)' }} aria-hidden="true" />
          <h2 className="text-base font-semibold">
            공동 랭킹 ({DEFAULT_RANKING_CONFIG.activeSeasonId} · {DEFAULT_RANKING_CONFIG.formulaVersion})
          </h2>
        </div>
        <StatusBadge label="개인 닉네임·명단 비공개" tone="accent" />
      </div>

      <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
        공개 공식: <code>0.4P + 0.3R + 0.2C + 0.1G</code> · 적격 참여자 {DEFAULT_RANKING_CONFIG.minParticipantsForPublicVisibility}명 이상인 교회만 공개 집계에 표시되며 개인 진행률·스트릭·참여자 명단은 노출하지 않습니다.
      </p>

      {loading ? (
        <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
          시즌 공동 랭킹을 불러오는 중입니다...
        </p>
      ) : !data || data.items.length === 0 ? (
        <p
          className="mt-4 rounded-xl border p-3 text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
        >
          현재 공개 기준(최소 활성 참여자 {DEFAULT_RANKING_CONFIG.minParticipantsForPublicVisibility}명)을 충족한 집계 교회가 없습니다. 소규모 집단 보호를 위해 기준 미만 교회는 공개 순위에 노출되지 않습니다.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--muted)' }}>
                <th className="py-2 pr-3">순위</th>
                <th className="py-2 pr-3">지역 · 교회명</th>
                <th className="py-2 pr-3">시즌 점수</th>
                <th className="py-2">기준 공식</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.churchId} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td className="py-2 pr-3 font-semibold">{item.rank}</td>
                  <td className="py-2 pr-3">
                    ({item.regionLabel}) {item.churchName}
                  </td>
                  <td className="py-2 pr-3 font-semibold">{item.score}</td>
                  <td className="py-2" style={{ color: 'var(--muted)' }}>
                    {item.formulaVersion}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PilgrimCard>
  );
}
