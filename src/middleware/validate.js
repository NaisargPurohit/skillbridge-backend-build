import { AppError } from '../utils/errors.js';

export const validate = (schema, source = 'body') => {
  return (req, res, next) => {
    const dataToValidate = req[source];
    const result = schema.safeParse(dataToValidate);

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));

      return next(new AppError(400, 'VALIDATION_ERROR', 'Validation failed', details));
    }

    req[source] = result.data;
    return next();
  };
};

export default validate;
