// Apoio aos testes unitários. Nada aqui usa dados financeiros reais.
export function makeCtx(now = '2026-08-15T12:00:00.000Z') {
  let counter = 0;
  let currentNow = now;
  return {
    newId(prefix = 'id') {
      counter += 1;
      return `${prefix}_${String(counter).padStart(3, '0')}`;
    },
    now() {
      return currentNow;
    },
    setNow(value) {
      currentNow = value;
    },
  };
}

export function ctxWithTime(now, prefix = 't') {
  let counter = 0;
  return {
    newId(p = prefix) {
      counter += 1;
      return `${p}_${counter}`;
    },
    now() {
      return now;
    },
  };
}
