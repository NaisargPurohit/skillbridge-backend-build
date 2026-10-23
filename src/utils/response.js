export const ok = (res, data, status = 200) => {
  return res.status(status).json({
    success: true,
    data,
  });
};

export default ok;
