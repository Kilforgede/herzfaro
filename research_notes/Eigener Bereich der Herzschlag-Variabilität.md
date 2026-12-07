# HRV relative to a person's own usual range — research note

Date of research: 2026-12-05. Scope: a citable, openly documented method for "own usual range" of resting RMSSD, and the limits of using it for a live reading. No population norms.

## How to read the source tags

- **[P]** primary paper, full text read (open-access version fetched and read in this session)
- **[P-thesis]** full text read in the author's PhD thesis, which reprints the published paper as a chapter (the journal version itself is paywalled; of the journal version I read only the abstract)
- **[A]** primary paper, abstract only
- **[S]** secondary source only (search-result snippet, or a paper/vendor citing the original)
- **[V]** vendor documentation page, read directly

Things I tried and could **not** open directly: the Springer full texts of Plews 2012 and Plews 2013 (login redirect), PubMed pages (cookie wall), WHOOP's HRV page (HTTP 403), Altini's Medium articles (HTTP 403), Javaloyes 2019 (restricted). These are tagged accordingly below.

---

## 1. How published approaches define an individual baseline and "normal range"

### 1a. Plews, Laursen, Kilding, Buchheit (2012 / 2013 / 2014)

- **Measurement.** HRV was recorded every morning on waking with a chest strap (Polar RS800cx). rMSSD was calculated from the **last 5 min of a 6-min supine rest recording**; occasional ectopic beats were replaced by interpolation. [P-thesis] Plews PhD thesis 2014, Chapter 3 (= Plews et al. 2012, Eur J Appl Physiol 112:3729–41) — https://hdl.handle.net/10292/7122 ; journal abstract [A] https://doi.org/10.1007/s00421-012-2354-4
- **Transform.** "Due to the skewed nature of HRV recordings, rMSSD data were log-transformed (ln)". [P-thesis] same source.
- **Baseline / trend value.** A **7-day rolling average** of Ln rMSSD (days 1–7, 2–8, …), plus a 7-day rolling coefficient of variation (CV) of Ln rMSSD. The abstract states that the 7-day rolling average declined toward non-functional overreaching in one athlete and stayed stable in the control. [P-thesis] + [A] same sources.
- **"Smallest worthwhile change" (SWC) = the band.** "The smallest worthwhile change (SWC) was calculated from the individual coefficient of variation (CV) in Ln rMSSD … over the **first two weeks** of recordings. It has been suggested that a change of more or less than **0.5 of an athlete's CV** is worthwhile" (citing Hopkins et al. 2009). So the band is baseline mean ± 0.5 × individual CV, with the CV taken from a fixed 2-week reference period — it is **not** a continuously rolling band in the original. [P-thesis] same source. (Hopkins 2009 itself not read — [S].)
- **Author's own summary of the method** (thesis general discussion): use two weeks of baseline measures to establish the SWC, recorded "during a 'normal' training load period"; then monitor with a 7-day rolling average (or micro-cycle average); a minimum of 3 recordings per week in trained athletes; two consecutive weekly-averaged values below the SWC plus a falling rolling average are treated as an early warning. [P-thesis] https://hdl.handle.net/10292/7122 (Chapter 8)
- **Why averaging.** Single-day values fell outside the SWC 63.6 % of the time in the healthy control athlete and 100 % in the overreached athlete; 7-day averages were far more discriminating. [P-thesis] same source.
- **Sample size caveat.** The 2012 study is a case comparison of **two** elite triathletes over 77 days. [A] https://doi.org/10.1007/s00421-012-2354-4
- **2013 Sports Medicine review** (Plews, Laursen, Stanley, Kilding, Buchheit): proposes "appropriate averaging techniques" and specific indices (Ln rMSSD : R-R ratio) to handle HRV saturation in elite athletes; states that in elite athletes both increases and decreases in HRV have been associated with negative adaptation. [A] https://doi.org/10.1007/s40279-013-0071-8 ; saturation passage read in the thesis reprint [P-thesis].
- **2014 compliance study** (Plews, Laursen, Le Meur, Hausswirth, Kilding, Buchheit, IJSPP): effect sizes and correlations with performance plateau after averaging 3–4 days; "use a minimum of 3 (randomly selected) valid data points per week". [A] https://doi.org/10.1123/ijspp.2013-0455 ; chapter text [P-thesis] adds that less-trained people probably need more (~5 days) because of larger day-to-day variation (CV 10.1 % in recreational runners vs 6.8 % in triathletes).
- **Critical note from a co-author.** Buchheit 2014: some authors use 0.5 or 1 × the within-athlete CV, others fractions of the between-athlete SD; the individual CV "is intuitively a better choice", **but** "there is currently no evidence that changes greater than any fraction of the CV would actually be meaningful in practice". [P] Buchheit 2014, Front Physiol 5:73 — https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2014.00073/full

### 1a-bis. A peer-reviewed variant using SD instead of CV (useful because it is a true "mean ± k·SD" band)

- Vesterinen et al. 2016 (Med Sci Sports Exerc 48:1347–54): every morning after waking and emptying the bladder, **4 min supine**, spontaneous breathing, chest belt; **7-day rolling average of RMSSD**; band "determined, as **mean ± 0.5 × SD**, from RMSSD values of **four weeks**" of a preparation period; band re-computed after four weeks. A value **either below or above** the band is treated as "a sign of an abnormal situation" (above = possible parasympathetic hyperactivity). The authors state the reference recordings "should not be performed under extensive stress factors, like work stress, sicknesses". [P] accepted manuscript — https://jyx.jyu.fi/handle/123456789/50625
- Javaloyes et al. 2019 (IJSPP 14:23–32) reportedly uses the same family of rule (4 baseline weeks, rolling average vs SWC). Not read; search snippet only. [S] https://pubmed.ncbi.nlm.nih.gov/29809080/

### 1b. Marco Altini / HRV4Training "normal values"

- **Baseline** = "your 7-day baseline, the average of your last 7 morning measurements" (7-day moving average). [V] HRV4Training Pro user guide — https://marcoaltini.substack.com/p/hrv4training-pro-user-guide
- **Normal range** = "your average over the past **60 days**, plus and minus **one standard deviation**"; also written as "your last 60 days, average ± 1 standard deviation". Values more than 1.5 SD **above** the average are flagged too. [V] same page.
- **Why 60 days:** a trade-off between "not being too reactive, or adjusting your normal values too quickly" and "not getting stuck in very old measurements or in seasonal changes"; the most recent 60 days are always used (rolling). [V] https://www.hrv4training.com/blog2/daily-score-baseline-and-normal-range-an-overview and https://marcoaltini.substack.com/p/whats-your-normal-range-for-heart
- **How it is used:** the daily value is checked against the normal range ("only variations outside of this normal range should trigger concern or more attention"); the 7-day baseline against the same range gives the more stable signal ("a low daily score with a baseline within range could be less problematic than a couple of low daily scores"). [V] https://www.hrv4training.com/blog2/daily-score-baseline-and-normal-range-an-overview
- **Scale:** the app's HRV number is "a logarithmic transformation of rMSSD". [V] https://hrv4training.com/faq.html
- **Protocol:** morning right after waking, natural breathing, one measurement per day; "60 seconds is enough for a reliable rMSSD"; sitting is recommended (the FAQ argues it avoids saturation in fit people lying down). [V] https://hrv4training.com/faq.html
- **Caveat on citability:** the ± 1 SD / 60-day definition is in vendor documentation, not in a peer-reviewed paper. Altini & Plews 2021 (Sensors 21:7932, n = 28,175 users) uses the app's data but does **not** define the normal range; it reports changes as percentages of each user's own average. [P] https://doi.org/10.3390/s21237932
- An earlier blog post says the Pro version's normal values are "a slightly narrower range" than the app's — the multiplier has evidently varied between products/versions. [V] https://www.hrv4training.com/blog2/the-big-picture

### 1c. Other vendors (only what the vendor publicly documents)

| Vendor | What is compared | Reference window | Band definition | Start-up | Tag / link |
|---|---|---|---|---|---|
| **Garmin** "HRV status" | 7-day average of overnight HRV | personal "baseline range" | Balanced = 7-day average within baseline range; Unbalanced = above **or** below; Low = well below. (Separate "Poor" level uses an age norm — not relevant here.) Width of the range is not published. | "three weeks of consistent sleep data" | [V] Forerunner 165 manual — https://www8.garmin.com/manuals/webhelp/GUID-607F08F6-33FC-40BF-9727-84E54043D82D/EN-US/GUID-9282196F-D969-404D-B678-F48A13D8D0CB.html |
| **Polar** Nightly Recharge "ANS charge" | last night (RMSSD, heart rate, breathing rate over roughly the first 4 h of sleep) | "usual level from the past **28 days**" | scale −10…+10, "around zero is your usual level"; no formula | three consecutive nights with successful sleep measurement | [V] https://support.polar.com/uk-en/nightly-recharge-recovery-measurement |
| **Oura** "HRV balance" | average HRV of "the past few weeks", recent days weighted more | "longer-term baseline"; "long-term" = past two months | not published | "up to two weeks" to learn averages | [V] https://support.ouraring.com/hc/en-us/articles/360057791533 (a search snippet of an earlier version of this article said 14 days vs three months — [S]) |
| **Kubios** readiness index | current resting measurement (uses Kubios' "PNS index", not RMSSD alone) | "customary" values of the past 3 months / "up to 90 days" | four categories: VERY LOW (2–3 % of your results), LOW (~14 %), NORMAL (~68 %), HIGH (~16 %). Formula not given; the percentages match cut-offs at −2 SD, −1 SD and +1 SD of a normal distribution (my inference). | "1–2 weeks of resting HRV data is essential" | [V] https://www.kubios.com/blog/hrv-readiness-score/ |
| **Elite HRV** Morning Readiness | each morning reading vs personal baseline; score built on ln(RMSSD) scaled to 0–100 | rolling **10-day** baseline | 1–10 gauge whose sensitivity adapts to the person's own fluctuation (SD / CV); exact mapping not published. Red (1–3) = "a wide swing in balance either towards the Sympathetic or Parasympathetic side", i.e. a large deviation in **either** direction; green (7–10) = "very close to your norm". | estimate after 2 days, baseline built over about 2 weeks | [V] https://help.elitehrv.com/article/74-how-the-hrv-baseline-works , https://help.elitehrv.com/article/54-how-do-you-calculate-the-hrv-score , https://help.elitehrv.com/article/57-the-1-10-relative-balance-score-morning-readiness |
| **WHOOP** | RMSSD during sleep vs own recent baseline | not found in official text | not published | — | [S] only: vendor page returned HTTP 403; statements come from search snippets of https://www.whoop.com/the-locker/heart-rate-variability-hrv/ . Baseline lengths of 14 or 30 days appear only in community posts — do not cite. |

Common pattern across all of them: a short recent window (1 night to 7–14 days) is compared with a longer personal window (10 days to 3 months); values above the range are treated as a deviation too, not as "better".

---

## 2. Is ln RMSSD used, and why?

- Yes. Plews et al.: rMSSD "log-transformed … due to the skewed nature of HRV recordings". [P-thesis] https://hdl.handle.net/10292/7122
- Shaffer & Ginsberg 2017: time-domain values "may be expressed in original units or as the natural logarithm (Ln) of original units to achieve a more normal distribution". [P] https://doi.org/10.3389/fpubh.2017.00258
- Muñoz et al. 2015 (n = 3,387): "SDNN and RMSSD data were log-transformed to obtain approximately normal distributions". [P] https://doi.org/10.1371/journal.pone.0138921
- Vendors: Elite HRV applies ln to RMSSD because RMSSD "does not chart in a linear fashion" [V] https://help.elitehrv.com/article/54-how-do-you-calculate-the-hrv-score ; HRV4Training reports "a logarithmic transformation of rMSSD" [V] https://hrv4training.com/faq.html
- Why RMSSD at all: reflects vagal (parasympathetic) modulation; more reliable than spectral indices; "the sensitivity of rMSSD and SD1 to breathing patterns is very low" compared with spectral indices; can be captured over very short periods. [P] Buchheit 2014 — https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2014.00073/full
- Counter-point: Vesterinen 2016 built its band on **untransformed** RMSSD, so ln is common practice, not universal. [P] https://jyx.jyu.fi/handle/123456789/50625
- Practical consequence (my inference, not from a source): a mean ± k·SD band assumes a roughly symmetric distribution, which is the reason to compute it on ln RMSSD and convert the limits back to ms only for display.

---

## 3. How much data before a baseline / range is usable?

| Source | Minimum stated | Tag |
|---|---|---|
| Plews 2012 / thesis | 2 weeks of "normal" period to establish the SWC | [P-thesis] https://hdl.handle.net/10292/7122 |
| Plews 2014 | ≥ 3 valid days per week for the weekly/rolling average (trained athletes); likely ~5 for recreational people | [A] https://doi.org/10.1123/ijspp.2013-0455 ; "~5" from [P-thesis] |
| Buchheit 2014 | average of at least 3–4 days; "using 4 tests halves the noise" | [P] https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2014.00073/full |
| Vesterinen 2016 | 4 weeks for the band; not recorded under unusual stress or illness | [P] https://jyx.jyu.fi/handle/123456789/50625 |
| HRV4Training | learning starts immediately; "best estimate when having all the 60 days"; most Pro insights "after about three weeks"; trend analysis from 40 days | [V] https://www.hrv4training.com/blog2/daily-score-baseline-and-normal-range-an-overview , https://marcoaltini.substack.com/p/hrv4training-pro-user-guide |
| Garmin | 3 weeks | [V] (link in 1c) |
| Oura | up to 2 weeks | [V] (link in 1c) |
| Kubios | 1–2 weeks | [V] (link in 1c) |
| Elite HRV | first estimate after 2 days, about 2 weeks to settle | [V] (link in 1c) |
| Polar | 3 nights (reference window 28 days) | [V] (link in 1c) |

Reading: published/vendor minimums cluster at **about 2 weeks for a first usable range**, 3–4 weeks for a settled one, and 60 days as a full window. "At least 3 of 7 days" is a published minimum for the 7-day average, not for the long-term range. No source I read gives a minimum **count** of measurements for the long-term range; any such count is a design choice.

---

## 4. Evidence that lower-than-usual resting RMSSD goes with strain, and the stated limits

**Evidence**

- Kim, Cheon, Bai, Lee, Koo 2018 (Psychiatry Investig 15:235–245): 37 publications; "In most studies, HRV variables changed in response to stress"; "the most frequently reported factor … was low parasympathetic activity, which is characterized by a decrease in the high-frequency band and an increase in the low-frequency band". [P] https://doi.org/10.30773/pi.2017.08.17 (read via https://pmc.ncbi.nlm.nih.gov/articles/PMC5900369)
- Altini & Plews 2021 (28,175 app users, about 9 million morning measurements, each compared with the person's own average): rMSSD −12 % after high alcohol intake (d = 0.55), −10 % when sick (d = 0.47), −4.8 % after hard training, +1.6 % after rest days, −3.2 % from follicular to luteal phase. [P] https://doi.org/10.3390/s21237932
- Plews 2012: falling 7-day Ln rMSSD average preceded non-functional overreaching (n = 1 vs 1 control). [A] https://doi.org/10.1007/s00421-012-2354-4
- Alcohol, within-person, 4,098 employees, first 3 h of sleep: design read in abstract; result direction not visible in the part of the abstract I retrieved. [A] Pietilä et al. 2018 — https://doi.org/10.2196/mental.9519
- Daily life: periods of RMSSD reduction **beyond what movement explains** were associated with worry, lower positive affect and tension — but **not** with the number of stressful events. [A] Verkuil et al. 2016 — https://doi.org/10.1007/s12160-016-9795-7

**Stated limits**

- Kim 2018, despite the title, reports **no pooled effect sizes**; it is a narrative review. The authors write: "few studies have confirmed whether HRV is a good indicator of stress"; "there was heterogeneity among the studies concerning the type of stress-eliciting task used and HRV reactivity"; findings for individual variables were inconsistent; "it is essential to consider the overall autonomic context as well as the patient's medical and psychological history". Most included studies are acute laboratory stressors or group comparisons, not "below own usual range" designs. RMSSD is one of several variables; the headline finding is phrased in terms of HF/LF. [P] same link.
- **Sensitive, not specific.** "HRV is a more sensitive but not specific marker of stress"; on any day several stressors act together and cannot be separated outside the laboratory. Effects are small in absolute terms (a few percent for training) against a typical measurement error of about 12 % for rMSSD. [P] Altini & Plews 2021 — https://doi.org/10.3390/s21237932
- **Higher is not automatically better.**
  - "Higher HRV is not always better since pathological conditions can produce HRV" (e.g. conduction abnormalities, atrial fibrillation). [P] Shaffer & Ginsberg 2017 — https://doi.org/10.3389/fpubh.2017.00258
  - Parasympathetic **saturation**: at low heart rates vagal HRV indices plateau or fall although vagal activity is high. Shown in 24-h recordings of 76 healthy subjects (35 saturated). [A] Kiviniemi et al. 2004 — https://doi.org/10.1152/ajpheart.00433.2004 . In athletes a fall in Ln rMSSD "should only be interpreted in light of the respective changes in resting HR". [P-thesis] https://hdl.handle.net/10292/7122 ; [P] Buchheit 2014.
  - Values **above** the personal band are treated as abnormal as well (possible parasympathetic hyperactivity in overreaching). [P] Vesterinen 2016.
- **Breathing.** "Shifts in respiration rate and volume can markedly change HRV indices (HF power, RSA, pNN50, RMSSD) without actually affecting vagal tone"; values under paced and normal breathing "can vary significantly". [P] Shaffer & Ginsberg 2017. (RMSSD is less breathing-dependent than spectral indices, not independent of breathing — [P] Buchheit 2014.)
- **Talking / mental activity.** "Simple mental and verbal activities markedly affect HRV through changes in respiratory frequency." [A] Bernardi et al. 2000 — https://doi.org/10.1016/S0735-1097(00)00595-7
- **Time of day.** HRV "increases during the night and decreases considerably during the morning hours"; "intra- and interpersonal comparisons of short-term measurements can only be meaningful if the same time of day is taken into account". [P] Sammito, Thielmann, Böckelmann 2024 — https://doi.org/10.3389/fphys.2024.1430458
- **Posture, movement, context.** "Influences of position, movement, recency of physical activity, tasks … can all affect measurements subtly or even greatly". [P] Shaffer & Ginsberg 2017.
- **Other noise.** Environment (noise, light, temperature), sleep, previous day's activity, hydration / plasma volume; "a single ectopic beat (or a skipped beat) over a 5-min recording can modify common HRV indices up to 50%". [P] Buchheit 2014.
- **Reference period quality.** If the reference period itself contains illness or unusual stress, the band "does not represent a normal situation". [P] Vesterinen 2016.

---

## 5. A live reading over 60 s or 5 min during the day

**What is supported**

- 5 min is the conventional short-term standard; "resting baselines as short as 1 min may be sufficient to measure HR, SDNN, and RMSSD as long as professionals carefully remove artifacts". The same review calls ultra-short measurements "controversial proxies" and notes that many validation studies had "serious methodological limitations" (correlation instead of agreement). [P] Shaffer & Ginsberg 2017 — https://doi.org/10.3389/fpubh.2017.00258
- Esco & Flatt 2014: lnRMSSD from 60 s vs 5 min at supine rest in 23 athletes: ICC up to 0.98, limits of agreement 0.00 ± 0.22 (ln units) for 60 s, ± 0.41 for 30 s, ± 0.94 for 10 s. "60 seconds appears to be an acceptable recording time". [A] https://pubmed.ncbi.nlm.nih.gov/25177179/ (J Sports Sci Med 13:535–541)
- Muñoz et al. 2015 (n = 3,387): "unnecessary to use recordings longer than 120 s to obtain accurate measures of RMSSD"; even 10 s is usable, averaging several is better. Conditions: **supine, quiet room, constant temperature, spontaneous breathing, "not allowed to talk or move"**. [P] https://doi.org/10.1371/journal.pone.0138921
- Stabilisation before the analysed window: 60 s was enough for endurance athletes, 90 s for university students. [P] Krejčí et al. 2018 — https://doi.org/10.1371/journal.pone.0205115 (PMC6175275)
- Laborde, Mosley, Thayer 2017 (recommendations): be in the posture for at least 5 min before the analysed period; stay "seated without speaking or making any movements", relax, "breathe spontaneously"; keep time of day constant; "don't compare recordings of different lengths"; keep body position the same between the reference and the comparison measurement; no alcohol 24 h, no meal 2 h, no caffeine beforehand in lab protocols. [P] https://doi.org/10.3389/fpsyg.2017.00213
- Vendor protocols consistent with this: Kubios — 1–5 min (≥ 3 min recommended), 15–30 s of relaxation first, breathe normally, no speaking, fixed position and time [V] https://www.kubios.com/blog/hrv-readiness-score/ ; HRV4Training — 60 s, natural breathing, one fixed morning measurement [V] https://hrv4training.com/faq.html

**What is not supported**

- All validation above is for **quiet, motionless rest**. I found no source validating a 60-s RMSSD taken at arbitrary moments of the day against a baseline built from morning measurements. Every method in section 1 uses a standardised daily measurement (morning) or sleep.
- RMSSD from everyday activities reportedly "was not reliable"; standardised conditions are advised. [S] search snippet on Mesquita et al. 2017 (Biology of Sport) — not read.
- In daily life, RMSSD has to be corrected for movement before a reduction can be read as psychological. [A] Verkuil et al. 2016.

**Posture and time of day**

- Most HRV measures are "greater in the supine compared to the standing position". [A] Young & Leicht 2011 — https://doi.org/10.1139/h10-103
- Reliability is "dependent on body position": ICC 0.65–0.89 supine vs 0.35–0.89 standing. [A] da Cruz et al. 2019 — https://doi.org/10.6061/clinics/2019/e806 ; supine also shows lower CV than standing [P] Buchheit 2014.
- Posture choice is deliberate and method-specific: supine is best tolerated; seated or standing is sometimes preferred to avoid saturation in fit people. [P] Buchheit 2014; [V] https://hrv4training.com/faq.html
- Time of day: comparisons are only meaningful at the same time of day. [P] Sammito et al. 2024.
- Conclusion drawn from these sources (my synthesis): values from different postures, or from clearly different times of day, should **not** be pooled into one range or compared against one range.

---

## Proposed defensible rule

**Rule**

1. **Transform.** Compute RMSSD from artefact-corrected RR intervals; work internally with ln(RMSSD); show ms only for display.
2. **Reference measurements.** Only resting measurements under one fixed protocol count toward the personal range: same posture (pick one — sitting or lying — and keep it), still, silent, spontaneous breathing, at least 60 s analysed after at least 60–90 s of settling (3–5 min analysed is better). At most one value per day (if several, use the day's first or the day's median — pick one and keep it).
3. **Usual range.** Mean ± 1 SD of the daily ln RMSSD values of the last 60 days (rolling).
4. **Day-level indicator.** 7-day rolling mean of ln RMSSD, shown only if at least 3 of the last 7 days have a valid value. Below range = "lower than usual", inside = "as usual", above = "higher than usual". Neutral wording for "higher" — not "better".
5. **Minimum data.** No indicator before 14 days containing at least 10 valid days; label it "preliminary" until 21 days; full window at 60 days.
6. **Live value.** Rolling ln RMSSD over the most recent 60 s (optionally also a 5-min value), compared with the same range, shown only while all hold: same posture as the reference measurements, no movement, no talking, at least 60–90 s since settling, artefact share low (hide if more than 10 % of intervals had to be corrected). Change the displayed level only if the new level persists for 2–3 minutes. Otherwise show "not comparable right now" instead of a level.
7. **Texts.** State that the indicator compares only with the person's own earlier values, that many everyday factors (alcohol, sleep, illness, training, cycle phase, breathing, time of day) move it, and that it is not a medical statement.

**What is taken from sources**

- ln RMSSD and the reason (skewed distribution): Plews 2012; Shaffer & Ginsberg 2017; Muñoz 2015.
- 7-day rolling average as the stable value: Plews 2012; Vesterinen 2016; HRV4Training; Garmin.
- At least 3 valid days out of 7: Plews 2014 (trained athletes; the thesis suggests about 5 for less-trained people — so 3 is the lower bound, 5 would be the cautious choice).
- Range = 60-day mean ± 1 SD, rolling: HRV4Training documentation (vendor, not peer-reviewed). Peer-reviewed alternatives with narrower bands: mean ± 0.5 SD of 4 weeks (Vesterinen 2016) or ± 0.5 × CV of 2 weeks (Plews 2012). Kubios' "normal ≈ 68 % of your results" is numerically the same idea as ± 1 SD.
- About 2 weeks before first use, 3 weeks for a settled status: Plews (2 weeks), Kubios (1–2 weeks), Oura (up to 2 weeks), Elite HRV (about 2 weeks), Garmin (3 weeks).
- Treating "above range" as a deviation and not as "good": Vesterinen 2016; Garmin ("unbalanced" = above or below); Elite HRV (red = wide swing in either direction); HRV4Training (flags > 1.5 SD above); saturation literature (Kiviniemi 2004; Plews; Buchheit 2014); Shaffer & Ginsberg 2017.
- 60 s as the shortest acceptable window, with settling time, at rest, silent, motionless, spontaneous breathing, fixed posture and time of day: Esco & Flatt 2014; Muñoz 2015; Krejčí 2018; Laborde 2017; Sammito 2024.
- 10 % artefact limit: exclusion criterion used in Altini & Plews 2021 (there applied to whole measurements).

**What is my own design choice (not in any source)**

- Using ± 1 SD instead of ± 0.5 SD. Reason: the narrower bands were built for 7-day averages of strictly standardised morning measurements; a wellness indicator with looser conditions should err toward "as usual".
- The numbers "10 valid days within 14" and "preliminary until 21 days".
- **Comparing a live 60-s value with a range built from daily values.** No source validates this. Two consequences to be aware of: (a) with a ± 1 SD band, roughly one third of perfectly ordinary single readings fall outside it by construction (assuming a normal distribution) — single live readings will flip levels far more often than the 7-day value; (b) a 60-s value differs from a 5-min value by up to about ± 0.2 ln units (Esco & Flatt), which is of the same order as a typical person's SD.
- The 2–3 minute persistence requirement and the "not comparable right now" state.
- Allowing daytime resting sessions (instead of a morning-only protocol) to build the range. If the app does this, time of day is uncontrolled, which Sammito 2024 says makes short-term comparisons unreliable. Mitigations (also my own): build the range only from sessions in the same posture, and either restrict comparison to a similar time-of-day band or say plainly in the UI that time of day affects the value.
- Excluding days tagged as ill or unusual from the reference window is suggested by Vesterinen's caveat but the exact handling is a design choice.

**Biggest caveats**

- The link "lower than own usual = more strain" is supported in direction but is small, non-specific and mostly shown for standardised morning or sleep measurements; Kim 2018 is a narrative review without pooled effects and says so itself.
- The most citable band definitions come from elite/recreational endurance athletes in tiny samples (Plews 2012: two athletes) or from vendor documentation; the SWC width has no validation against outcomes (Buchheit 2014).
- Posture, time of day, breathing, speech and movement each shift RMSSD by amounts comparable to the band width; without controlling them a live level is not interpretable.
- Chest-strap RR data with ectopic beats or dropouts distort RMSSD strongly; artefact handling matters more for 60-s windows than for 5-min ones.
