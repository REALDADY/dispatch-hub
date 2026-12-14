import type { Pagination as PaginationInfo } from '../api/types';

type Props = { pagination: PaginationInfo; onPageChange: (page: number) => void };

export function Pagination({ pagination, onPageChange }: Props) {
  const { page, totalPages, total } = pagination;
  return (
    <nav className="pagination" aria-label="Pagination">
      <span>
        {total} result{total === 1 ? '' : 's'} · page {page} of {totalPages}
      </span>
      <div className="pagination__buttons">
        <button
          type="button"
          className="btn btn--ghost"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
