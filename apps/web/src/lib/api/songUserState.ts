import { ApiResponse } from '@/types/apiRoute';
import { SongUserStateIds } from '@/types/song';

import { instance } from './client';

export async function getSongUserState() {
  const response = await instance.get<ApiResponse<SongUserStateIds>>('/songs/user-state');
  return response.data;
}
