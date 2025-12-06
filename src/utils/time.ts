import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export const formatDateTime = (iso: string): string => {
  return dayjs(iso).format('MMM D, YYYY h:mm A');
};

export const formatTime = (iso: string): string => {
  return dayjs(iso).format('h:mm A');
};

export const formatDate = (iso: string): string => {
  return dayjs(iso).format('MMM D, YYYY');
};

export const nowISO = (): string => {
  return dayjs().toISOString();
};

export const addMinutes = (iso: string, minutes: number): string => {
  return dayjs(iso).add(minutes, 'minute').toISOString();
};

