import type { ListPagination } from '@/lib/admin/list-page';

interface ListPagerProps {
  pagination: ListPagination;
  disabled: boolean;
  onPage: (page: number) => void;
}

export function ListPager({ pagination: { page, totalPages, total }, disabled, onPage }: ListPagerProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
      <span aria-live="polite">{total} matching · Page {page} of {totalPages}</span>
      {totalPages > 1 && (
        <>
          <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-50"
            disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
          <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-50"
            disabled={disabled || page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
        </>
      )}
    </div>
  );
}
