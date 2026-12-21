import type { PaymentMode } from '../../../types';
import type { HistoryItem } from '../types';

export function item(
  title: string,
  amount: number,
  date: string,
  participants: string[] = ['Alex'],
  mode: PaymentMode = 'Credit Card'
): HistoryItem {
  return { title, amount, date, participants, mode };
}
