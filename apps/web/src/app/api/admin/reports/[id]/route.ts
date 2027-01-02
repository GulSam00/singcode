import { PostgrestError } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { AdminReportAction, ReviewReportResult } from '@/types/report';
import { getAdminUser } from '@/utils/getAdminUser';
import { INVALID_TEXT_REPRESENTATION } from '@/utils/pointRpcError';

const POSTGRES_UNIQUE_VIOLATION = '23505';

function isAdminReportAction(value: unknown): value is AdminReportAction {
  return value === 'approve' || value === 'reject';
}

const isReviewReportResult = (value: unknown): value is ReviewReportResult =>
  typeof value === 'object' &&
  value !== null &&
  'status' in value &&
  'awarded' in value &&
  (value.status === 'applied' || value.status === 'rejected') &&
  typeof value.awarded === 'number';

/**
 * review_song_report(song-report-review.sql)가 raise exception으로 보내는 키 → HTTP 응답.
 * 키는 error.message로 온다(pointRpcError.ts와 같은 방식).
 */
const REVIEW_RPC_ERRORS: Record<string, { status: number; error: string }> = {
  not_authenticated: { status: 401, error: 'User not authenticated' },
  not_admin: { status: 403, error: 'Forbidden' },
  invalid_action: { status: 400, error: 'Invalid action' },
  report_not_found: { status: 404, error: 'Report not found' },
  report_already_processed: { status: 409, error: 'Report already processed' },
  song_not_found: { status: 404, error: 'Song not found' },
  // 요청자가 탈퇴해 보상을 줄 사람이 없다. 승인 전체가 롤백됐으므로 거부하거나 DB에서 직접 처리한다.
  user_not_found: { status: 409, error: 'Reporter not found' },
};

const toReviewRpcErrorResponse = (error: PostgrestError) => {
  const mapped = REVIEW_RPC_ERRORS[error.message];
  if (mapped) return mapped;
  // 금영 번호는 unique다. 다른 곡이 이미 가진 번호를 승인하면 여기로 온다(곡·포인트 모두 롤백됨).
  if (error.code === POSTGRES_UNIQUE_VIOLATION) {
    return { status: 409, error: 'Number already used by another song' };
  }
  if (error.code === INVALID_TEXT_REPRESENTATION) {
    return { status: 400, error: 'Invalid reportId' };
  }
  return null;
};

/**
 * 곡 정보 수정 요청 승인·거부.
 * 곡 수정 · 요청 상태 변경 · 요청자 보상(승인 시 REPORT_REWARD) · 이전 값 기록은 DB 함수
 * review_song_report가 한 트랜잭션으로 한다. 예전처럼 라우트에서 update를 따로 보내면
 * 중간 실패 시 곡만 바뀌고 요청은 대기중으로 남는다.
 * 관리자 확인은 두 겹이다: 여기서 ADMIN_USER_ID(빠른 거절), DB에서 app_admins(RPC 직접 호출 차단).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<ApiResponse<ReviewReportResult>>> {
  try {
    const supabase = await createClient();
    await getAdminUser(supabase);

    const { id: reportId } = await params;
    const { action } = await request.json();

    if (!reportId) {
      return NextResponse.json({ success: false, error: 'Missing reportId' }, { status: 400 });
    }
    if (!isAdminReportAction(action)) {
      return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('review_song_report', {
      p_report_id: reportId,
      p_action: action,
    });

    if (error) {
      const mapped = toReviewRpcErrorResponse(error);
      if (mapped) {
        return NextResponse.json(
          { success: false, error: mapped.error },
          { status: mapped.status },
        );
      }
      throw error;
    }

    if (!isReviewReportResult(data)) {
      throw new Error('Unexpected review_song_report response');
    }

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof Error && error.cause === 'auth') {
      return NextResponse.json(
        { success: false, error: 'User not authenticated' },
        { status: 401 },
      );
    }
    if (error instanceof Error && error.cause === 'forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    console.error('Error in admin report PATCH API:', error);
    return NextResponse.json({ success: false, error: 'Failed to update report' }, { status: 500 });
  }
}
