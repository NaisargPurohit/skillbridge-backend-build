export const paginate = (query = {}) => {
  let page = parseInt(query.page, 10);
  let limit = parseInt(query.limit, 10);

  if (isNaN(page) || page < 1) {
    page = 1;
  }
  if (isNaN(limit) || limit < 1) {
    limit = 20;
  }
  if (limit > 50) {
    limit = 50;
  }

  const skip = (page - 1) * limit;

  return { page, limit, skip };
};

export const pageResult = (items, total, page, limit) => {
  return {
    items,
    page,
    limit,
    total,
  };
};

export default { paginate, pageResult };
