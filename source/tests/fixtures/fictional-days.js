// FICTIONAL TEST DATA. Invented museums and dates for automated tests only.
// The site never loads this file. The test runner swaps it in for data/free-days.js.
window.CFD_DATA = { fixture: true,
  museums: [
    { id: "testa", name: "Fictional Museum A", area: "Test", status: "dated", who: "il_resident", summary: "Fictional.", proof: "Test proof, with comma; and semicolon.", booking: "Test booking.", booking_need: "required", catch: "Test catch.", source: "https://museum-a.example/", book: "https://museum-a.example/book", checked: "2030-01-01" },
    { id: "testb", name: "Fictional Museum B", area: "Test", status: "dated", who: "everyone", summary: "Fictional.", proof: "None.", booking: "None.", booking_need: "optional", catch: "Test catch.", source: "https://museum-b.example/", book: "https://museum-b.example/book", checked: "2030-01-01" },
    { id: "nmma", name: "Fictional Always Free", area: "Test", status: "always_free", who: "everyone", summary: "Fictional.", proof: "None.", booking: "None.", booking_need: "none", catch: "None.", source: "https://museum-c.example/", book: "", checked: "2030-01-01" }],
  days: [
    { id: "testa-1", museum: "testa", date: "2030-01-04", start: "09:00", end: "17:00", basis: "listed_date", note: "", checked: "2030-01-01", recheck: "2030-01-15" },
    { id: "testa-2", museum: "testa", date: "2030-01-05", start: "", end: "21:00", basis: "listed_date", note: "Fictional note", checked: "2030-01-01", recheck: "2030-01-15" },
    { id: "testb-1", museum: "testb", date: "2030-01-06", start: "17:00", end: "21:00", basis: "recurring_rule", note: "", checked: "2030-01-01", recheck: "2030-01-15" },
    { id: "testb-2", museum: "testb", date: "2030-01-07", start: "10:00", end: "16:00", basis: "listed_date", note: "", checked: "2030-01-01", recheck: "2030-01-15" }] };
