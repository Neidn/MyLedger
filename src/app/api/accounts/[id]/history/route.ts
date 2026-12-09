import { NextResponse, type NextRequest } from 'next/server';
import { getRepository } from '@/lib/repository';
import { apiError } from '../../../_shared/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One account's transactions with running balance. Query: month=YYYY-MM (omit for all time). */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const month = request.nextUrl.searchParams.get('month') || undefined;
    return NextResponse.json({ history: getRepository().getAccountHistory(id, month) });
  } catch (error) { return apiError(error); }
}
