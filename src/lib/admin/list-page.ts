const pageSize = 50;

export function listPage(requestedPage: number, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  return {
    range: { skip: (page - 1) * pageSize, take: pageSize },
    pagination: { page, totalPages, total },
  };
}

export type ListPagination = ReturnType<typeof listPage>['pagination'];
