import '@testing-library/jest-dom';

// Mock next/font/google for Jest: any font (Geist, Fraunces, Figtree, ...) becomes a harmless stub
jest.mock('next/font/google', () =>
    new Proxy(
        {},
        {
            get: (_target, prop) =>
                prop === '__esModule' ? true : () => ({ variable: 'mock-font-var', className: 'mock-font' }),
        }
    )
);

// No test may depend on the network: every name "resolves" to a public address. (safeFetch looks names up before it fetches a link; the tests
// that need another answer pass their own resolver.)
jest.mock('dns/promises', () => ({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
}));
