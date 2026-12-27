# Authority test

Does the app name the right authority for a road, compared with official documents?

## Result

| Points | Correct | Wrong | Uncertain |
|---|---|---|---|
| **With an official document (27)** | **26** | **1** | **0** |
| Road or toll road named in the document (21) | 21 | 0 | 0 |
| Only a section between two places is listed (6) | 5 | 1 | 0 |
| Without an official document (3), not part of the score | 1 | 0 | 2 |

- **The wrong one is Jalan Mercedez Benz in Gunung Putri, and our answer key may be the mistake.** The key says West Java, because we took this road for part of the provincial section Cileungsi - Cibinong. The app says Kabupaten Bogor. We checked after the run: the Bina Marga map takes that section along other roads, and [Perda Kabupaten Bogor 11/2016](https://wargi.jabarprov.go.id/uploads/media_lib/7fd81310c0dd94a42fe4cc7fccda4850.pdf) lists Tlajung Udik - Wanaherang - Cileungsi apart from the provincial roads. No document names this road, so we did not change the key, and the point still counts as wrong.
- **The two uncertain points are outside the covered area,** in Depok and Tangerang Selatan. The app said "unsupported" for both, as it should. It always labels that answer uncertain.
- **The third point without a document is the housing estate Legenda Wisata.** The app named the estate management, as we expected, but we found no official document to confirm it.
- **Roads next to a toll road:** for Jalan MT Haryono and Jalan TB Simatupang, the app first asked whether the pothole was on the toll road. After "no", it named the right authority.

[`results.json`](results.json) lists the outcome for every point.

## Method

- **Points:** 30 in [`test_points.json`](test_points.json): 13 DKI Jakarta roads, 6 toll roads, 3 national roads, 2 West Java roads, 3 Kabupaten Bogor roads, 1 housing estate and 2 places outside the covered area.
- **Coordinates** come from OpenStreetMap, not from the app's `roads.geojson`.
- **Key:** each point names its document and the entry in it. The key and the counting rules were written before the first run.
- **Questions:** the script answers a question only when the app asks it, the way a user who knows the road would. The location accuracy is set to 10 m.
- **Uncertain** means that the app itself labels its answer uncertain. Otherwise the answer is **correct** if the authority is the same as in the key, and **wrong** if not.

| Roads | Document |
|---|---|
| DKI Jakarta | [Kepgub DKI 312/2022](https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2022KEPGUB0031312.pdf) |
| National | [SK Menteri PUPR 1688/KPTS/M/2022](https://binamarga.pu.go.id/index.php/nspk/detail/keputusan-menteri-pupr-nomor-430kptsm2022-tentang-penetapan-ruas-jalan-menurut-statusnya-sebagai-jalan-nasional) |
| Toll | [BPJT list of toll roads and operators](https://bpjt.pu.go.id/daftar-ruas-jalan-tol-dan-bujt/) |
| West Java | [Perda Jawa Barat 9/2022](https://peraturan.go.id/files/perda-provinsi-jawa-barat-no-9-tahun-2022.pdf) |
| Kabupaten Bogor | [Perda Kabupaten Bogor 1/2024](https://peraturan.bpk.go.id/Download/360474/2024pd3201001.pdf) |

To run it again, download the road data once and run this from the repo root:

```bash
python scripts/fetch_roads.py
python -m eval.authority.evaluate
```

**Limits.**

- **The DKI points are easy.** The app gives every road in Jakarta to Dinas Bina Marga unless it is on a toll or national road, so 13 correct answers say little about harder cases.
- **Sections are matched by hand.** For 6 points in Gunung Putri, the document lists only the two ends of a section. Which street that is, is our reading of the map.
- **Two documents are not road status decrees.** We did not find an official copy of the West Java decree or a Kabupaten Bogor decree. Their spatial plans (Perda) list the roads instead. The one for Bogor lists local roads without stating who manages each one.
- **The toll and national answers are not fully independent.** The app's map comes from the same ministry as those documents.
- **Every point lies on the road, and every answer is right.** Real users have a less accurate location and can answer wrongly, so expect more mistakes in practice.
- Claude, an AI assistant, picked the points and read the documents. Razqa then checked the 6 points matched by hand. No person has checked the other points against the documents.
