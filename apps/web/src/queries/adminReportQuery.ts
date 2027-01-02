import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { toast } from 'sonner';

import { getAdminReports, patchAdminReport } from '@/lib/api/adminReport';
import { AdminReportAction, AdminReportStatusFilter } from '@/types/report';
import { isSuccessResponse } from '@/utils/isSuccessResponse';

export const adminReportsQueryKey = (status: AdminReportStatusFilter) =>
  ['adminReports', status] as const;

export const useAdminReportsQuery = (status: AdminReportStatusFilter, enabled: boolean = true) => {
  return useQuery({
    queryKey: adminReportsQueryKey(status),
    queryFn: async () => {
      const response = await getAdminReports(status);
      if (!response.success) {
        return [];
      }
      return response.data || [];
    },
    enabled,
  });
};

interface PatchAdminReportArgs {
  reportId: string;
  action: AdminReportAction;
}

export const usePatchAdminReportMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ reportId, action }: PatchAdminReportArgs) => patchAdminReport(reportId, action),
    onSuccess: response => {
      queryClient.invalidateQueries({ queryKey: ['adminReports'] });
      const result = isSuccessResponse(response) ? response.data : undefined;
      if (result?.status === 'applied') {
        toast.success(
          result.awarded > 0
            ? `신고를 승인하고 요청자에게 ${result.awarded}P를 지급했습니다.`
            : '신고를 승인했습니다.',
        );
        return;
      }
      toast.success('신고를 거절했습니다.');
    },
    onError: error => {
      console.error('Patch admin report error:', error);
      if (error instanceof AxiosError && error.response?.status === 409) {
        // 409는 세 갈래다. 어느 경우든 곡·상태·포인트는 바뀌지 않았다(한 트랜잭션).
        const body: unknown = error.response.data;
        const serverError =
          typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
        if (serverError === 'Number already used by another song') {
          toast.error('다른 곡이 이미 쓰는 번호라 반영할 수 없습니다.');
        } else if (serverError === 'Reporter not found') {
          toast.error('요청자가 탈퇴해 보상을 줄 수 없습니다. 거절로 처리해 주세요.');
        } else {
          toast.error('이미 처리된 신고입니다.');
        }
        return;
      }
      if (error instanceof AxiosError && error.response?.status === 403) {
        toast.error('관리자 권한이 없습니다.');
        return;
      }
      const message = error instanceof Error ? error.message : '신고 처리 실패';
      toast.error(message);
    },
  });
};
