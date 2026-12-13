export interface BatchDates {
    startDate: string | null;
    endDate: string | null;
}

export interface BatchDateRecord extends BatchDates {
    name: string;
}

export const BATCH_START_DATE_LABEL = "Batch Started Date";
export const BATCH_END_DATE_LABEL = "Batch End Date";

export function batchDateToUtc(date: string): Date {
    return new Date(`${date}T00:00:00Z`);
}
