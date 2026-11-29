// Slice of voter-list src/model.ts: only the row type the sheet reader returns, without the weight, dues and reason fields.
import type { Capacity } from "./text";

/** One line read from a sheet. */
export interface ListRow {
  id: number;
  rowNo: number;
  unit: string;
  unitKey: string;
  name: string;
  capacity: Capacity | null;
  mobile: string;
  email: string;
  isVoter: boolean | null;
  canAttend: boolean;
  canVote: boolean;
  sourceRow?: number | null;
}

export type NewRow = Omit<ListRow, "id">;
