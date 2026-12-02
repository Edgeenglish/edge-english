import SpecialLessons from './SpecialLessons';

// 일회성 수업 (홍보용 수업·데모 레슨, 정책 원본 H26(233)). 로그인한 운영자(TOTP까지)만, ?demo=1 은 가상 데이터
export const dynamic = 'force-dynamic';

export default async function SpecialPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  return <SpecialLessons demo={demo === '1'} />;
}
