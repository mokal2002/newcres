export class PaginationError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
  }
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  options: { defaultPageSize?: number; maxPageSize?: number } = {}
): PaginationParams {
  const defaultPageSize = options.defaultPageSize ?? 20;
  const maxPageSize = options.maxPageSize ?? 100;

  const rawPage = searchParams.get("page");
  const rawPageSize = searchParams.get("pageSize");

  let page = 1;
  if (rawPage !== null && rawPage !== "") {
    if (!/^\d+$/.test(rawPage)) {
      throw new PaginationError("Invalid page parameter: must be a positive integer");
    }
    page = Number(rawPage);
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new PaginationError("Invalid page parameter: must be >= 1");
    }
  }

  let pageSize = defaultPageSize;
  if (rawPageSize !== null && rawPageSize !== "") {
    if (!/^\d+$/.test(rawPageSize)) {
      throw new PaginationError("Invalid pageSize parameter: must be a positive integer");
    }
    pageSize = Number(rawPageSize);
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > maxPageSize) {
      throw new PaginationError(`Invalid pageSize parameter: must be between 1 and ${maxPageSize}`);
    }
  }

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
  };
}

export function buildPaginationMeta(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
