export const EVENT = { name: 'NV Cyclothon', date: '22 November 2026', location: 'Rewa, Madhya Pradesh', startTime: '5:30 AM', association: 'Rewa District Cycling Association', edition: 3, editionLabel: '3rd Edition' };
export const EDITIONS = [
  { number: 'I', year: '2024', tagline: 'The first pedal', caption: 'Vindhya\u2019s cyclists find their tribe and set the pace for what a community ride can feel like.' },
  { number: 'II', year: '2025', tagline: 'The movement', caption: 'A bigger start line, stronger routes, and a growing community that shows up for every rider.' },
  { number: 'III', year: '2026', tagline: 'The next chapter', caption: 'Bigger routes, more categories, and a race-day experience built around every kind of rider. You\u2019re in it.' },
];
export const RIDE_OPTIONS = [
  { distance: '60 Km Road Challenge', length: '60 KM', title: 'Road Challenge', description: 'A 60 km road test for determined riders aged 18 and above.', fee: '₹899 early bird', pricing: '₹899 early bird · ₹1,099 regular · ₹1,299 last week', capacity: 100, minAge: 18, jersey: true, kit: ['Jersey', 'Medal', 'Bib number', 'E-certificate', 'Hydration', 'Medical support', 'Photography'], color: 'lime' },
  { distance: '30 Km MTB Challenge', length: '30 KM', title: 'MTB Challenge', description: 'A 30 km mountain-bike challenge for riders aged 16 and above.', fee: '₹799 early bird', pricing: '₹799 early bird · ₹999 regular · ₹1,199 last week', capacity: 150, minAge: 16, jersey: true, kit: ['Jersey', 'Medal', 'Bib number', 'E-certificate', 'Hydration', 'Medical support', 'Photography'], color: 'orange' },
  { distance: '10 Km Green Ride', length: '10 KM', title: 'Green Ride', description: 'A 10 km community ride for a cleaner, greener city.', fee: '₹399 early bird', pricing: '₹399 early bird · ₹499 regular · ₹599 last week', capacity: 200, minAge: 10, jersey: false, kit: ['Bib', 'Medal', 'E-certificate', 'Hydration'], color: 'pink' },
  { distance: 'Kid-o-thon', length: 'KIDS', title: 'Kid-o-thon', description: 'A joyful, family-friendly ride for ages 10–13 in a closed, monitored area.', fee: '₹299 fixed', pricing: '₹299 fixed fee', capacity: 50, minAge: 10, maxAge: 13, jersey: false, kit: ['Medal', 'Certificate', 'Refreshment'], color: 'sky' },
];

export const DEFAULT_SOCIAL_LINKS = {
  instagram: "https://www.instagram.com/nvcyclothon",
  youtube: "https://www.youtube.com/@nvcyclothon",
  facebook: "https://www.facebook.com/nvcyclothon",
  linkedin: "https://www.linkedin.com/company/nvcyclothon",
};

