import test from 'node:test';
import assert from 'node:assert/strict';
import { initialRideCategory, registrationStepFields, invalidRegistrationStep } from '../src/features/cyclothon/registrationSteps.js';
import { getMergedRideOptions, rideAgeLabel } from '../src/features/cyclothon/rideOptions.js';
import { isPublishedEventPhoto } from '../src/features/cyclothon/publicEventContent.js';

test('general and invalid links leave category unselected; valid links preserve choice', () => {
  assert.equal(initialRideCategory(''), '');
  assert.equal(initialRideCategory('?route=not-a-category'), '');
  assert.equal(initialRideCategory('?route=Kid-o-thon'), 'Kid-o-thon');
  assert.equal(initialRideCategory('?route=30%20Km%20MTB%20Challenge'), '30 Km MTB Challenge');
});
test('category step validates only the choice; details step includes conditional guardian and alternate contact checks', () => {
  assert.deepEqual(registrationStepFields({ step: 0 }), ['ride_category']);
  const adult = registrationStepFields({ step: 1, organizationType: 'Individual', whatsappUsePrimary: true });
  assert(adult.includes('age'));
  assert(!adult.includes('guardian_email'));
  assert(!adult.includes('waiver_accepted'));
  const minor = registrationStepFields({ step: 1, guardianRequired: true, organizationType: 'School/College', whatsappOptIn: true, whatsappUsePrimary: false });
  for (const field of ['guardian_name', 'guardian_email', 'guardian_phone_raw', 'guardian_relationship', 'organization_name', 'whatsapp_phone_raw']) assert(minor.includes(field));
});
test('final validation returns to the earliest invalid step, including hidden fields', () => {
  assert.deepEqual(invalidRegistrationStep({ waiver_accepted: {}, email: {} }), { field: 'email', step: 1 });
  assert.deepEqual(invalidRegistrationStep({ age: {}, ride_category: {} }), { field: 'ride_category', step: 0 });
  assert.deepEqual(invalidRegistrationStep({ privacy_accepted: {} }), { field: 'privacy_accepted', step: 2 });
});
test('missing or incomplete availability never becomes a live stock claim or a zero fee', () => {
  const [ride] = getMergedRideOptions();
  assert.equal(ride.hasLiveAvailability, false);
  assert.equal(ride.current_fee_paise, null);
  const [incomplete] = getMergedRideOptions({}, true, { categories: { '60 Km Road Challenge': { available_slots: null, current_fee_paise: null } } });
  assert.equal(incomplete.hasLiveAvailability, false);
  assert.equal(incomplete.current_fee_paise, null);
  assert(!incomplete.fee.startsWith('₹0 '));
});
test('published availability and custom ages drive the same category data', () => {
  const rides = getMergedRideOptions({ 'Kid-o-thon': { min_age: 7, max_age: 12, regular: 35000 } }, false, { registration_open: false, categories: { 'Kid-o-thon': { available_slots: 0, current_fee_paise: 35000, is_full: true } } });
  const kid = rides.find((ride) => ride.distance === 'Kid-o-thon');
  assert.equal(kid.minAge, 7); assert.equal(kid.maxAge, 12);
  assert.equal(kid.current_fee_paise, 35000); assert.equal(kid.isFull, true);
  assert.equal(kid.hasLiveAvailability, true); assert.equal(kid.registrationOpen, false);
  assert.equal(rides.find((ride) => ride.distance === '10 Km Green Ride').minAge, 10);
});
test('admin-published photos from any HTTP host display; unsafe and unpublished photos do not', () => {
  for (const image_url of ['javascript:alert(1)', 'data:image/svg+xml,test']) assert.equal(isPublishedEventPhoto({ image_url }), false);
  for (const image_url of ['https://images.unsplash.com/photo-admin', 'https://images.pexels.com/published', '/uploads/event-2025.jpg', 'https://res.cloudinary.com/organizer/image/upload/event.jpg']) assert.equal(isPublishedEventPhoto({ image_url }), true);
  assert.equal(isPublishedEventPhoto({}), false);
  assert.equal(isPublishedEventPhoto({ image_url: "/uploads/unpublished.jpg", featured: false }), false);
});

test('explicitly cleared age limits remain consistent with backend eligibility', () => {
  const kid = getMergedRideOptions({ 'Kid-o-thon': { min_age: null, max_age: null } }).find((ride) => ride.distance === 'Kid-o-thon');
  assert.equal(kid.minAge, null); assert.equal(kid.maxAge, null);
  assert.equal(rideAgeLabel(kid), 'See eligibility at registration');
  assert.equal(rideAgeLabel({ minAge: 7, maxAge: 12 }), 'Ages 7–12');
});
