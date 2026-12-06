import { describe, expect, it } from 'vitest';
import { anonymizePath } from './firebase';

describe('anonymizePath', () => {
  it('removes enquiry keys and record ids before analytics sees them', () => {
    expect(anonymizePath('/enquiry/df292979-1704-4cd9-9b14-1476defd0c9d')).toBe('/enquiry/:key');
    expect(anonymizePath('/leads/21a921b9-b512-421f-84e2-b33f8ef42458')).toBe('/leads/:id');
    expect(anonymizePath('/dashboard')).toBe('/dashboard');
  });
});
