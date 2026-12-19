import { apiClient } from "./client";
import type { ICreateRoomResponse } from "../types/ICreateRoomResponse";

export interface ICreateRoomPayload {
  media_id?: string;
  room_name: string;
  is_private: boolean;
  password?: string;
  source_type?: "catalog" | "youtube";
  youtube_video_id?: string;
  youtube_url?: string;
  youtube_title?: string;
}

export interface IUpdateRoomVideoPayload {
  youtube_video_id?: string;
  youtube_url?: string;
  youtube_title?: string;
}

export const createRoomAPI = (payload: ICreateRoomPayload) =>
  apiClient.post<ICreateRoomResponse>('/rooms/create', payload);

export const getRoomByIdAPI = (roomId: string) =>
  apiClient.post<any>('/rooms/get', { roomId });

export const joinRoomAPI = (roomId: string, password?: string) =>
  apiClient.post<any>('/rooms/join', { roomId, password });

export const closeRoomAPI = (roomId: string) =>
  apiClient.post<any>('/rooms/close', { roomId });

export const updateRoomVideoAPI = (roomId: string, payload: IUpdateRoomVideoPayload) =>
  apiClient.post<any>('/rooms/update-video', { roomId, ...payload });