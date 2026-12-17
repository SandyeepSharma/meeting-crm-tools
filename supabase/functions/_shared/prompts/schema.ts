// Tiny JSON schema builders that stay inside the structured-output subset:
// every object has additionalProperties false and lists all keys as required; nullables use type arrays.

type S = Record<string, unknown>;

export const str = (description?: string): S => ({ type: "string", ...(description ? { description } : {}) });
export const nstr = (description?: string): S => ({ type: ["string", "null"], ...(description ? { description } : {}) });
export const num = (description?: string): S => ({ type: "number", ...(description ? { description } : {}) });
export const nnum = (description?: string): S => ({ type: ["number", "null"], ...(description ? { description } : {}) });
export const int = (description?: string): S => ({ type: "integer", ...(description ? { description } : {}) });
export const nint = (description?: string): S => ({ type: ["integer", "null"], ...(description ? { description } : {}) });
export const bool = (description?: string): S => ({ type: "boolean", ...(description ? { description } : {}) });
export const arr = (items: S, description?: string): S => ({ type: "array", items, ...(description ? { description } : {}) });
export const enm = (values: string[], description?: string): S => ({ type: "string", enum: values, ...(description ? { description } : {}) });

export const obj = (properties: Record<string, S>, description?: string): S => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
  ...(description ? { description } : {}),
});

/** Same as obj but the value may be null. */
export const nobj = (properties: Record<string, S>, description?: string): S => ({
  anyOf: [obj(properties, description), { type: "null" }],
});
