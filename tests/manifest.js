/* Daftar file paket uji (data fiktif K02) di folder testdata/. */
window.TEST_PACKS = {
  S1: { daftar: 'K02_S1_Data_CAPEX_Agu2026_Daftar.xlsx', pdfs: ['3101', '3102', '3103', '3104'].map(function (n) { return 'K02_S1_Paket_PO-CPX-08-' + n + '.pdf'; }) },
  S2: { daftar: 'K02_S2_Data_CAPEX_Sep2026_Daftar.xlsx', pdfs: ['3101', '3102', '3103', '3104', '3105', '3106'].map(function (n) { return 'K02_S2_Paket_PO-CPX-09-' + n + '.pdf'; }) },
  S3: { daftar: 'K02_S3_Data_CAPEX_Okt2026_Daftar.xlsx', pdfs: ['3101', '3102', '3103', '3104', '3105', '3106', '3107'].map(function (n) { return 'K02_S3_Paket_PO-CPX-10-' + n + '.pdf'; }) },
  S5: { daftar: 'K02_S5_Data_CAPEX_Nov2026_Daftar.xlsx', pdfs: ['3101', '3102', '3103', '3104', '3105'].map(function (n) { return 'K02_S5_Paket_PO-CPX-11-' + n + '.pdf'; }) }
};
window.TEST_MASTER = 'K02_Konteks_Master_dan_Template.xlsx';

/* Muat file uji sebagai objek mirip File { name, arrayBuffer() } lewat fetch (perlu serve.ps1). */
window.loadTestFile = async function (path) {
  var r = await fetch(path);
  if (!r.ok) throw new Error('Gagal memuat ' + path + ' (' + r.status + ')');
  var buf = await r.arrayBuffer();
  var name = path.split('/').pop();
  return { name: name, size: buf.byteLength, arrayBuffer: function () { return Promise.resolve(buf.slice(0)); } };
};
