"""로컬 통합 테스트용 가짜 DART / KRX / SEIBRO / KIND 서버 (python3 tests/mock_server.py)"""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs

CB1 = {"rcept_no": "20261201000001", "corp_cls": "K", "corp_code": "00111111", "corp_name": "테스트전자",
       "bd_tm": "3", "bd_knd": "무기명식 이권부 무보증 사모 전환사채", "bd_fta": "5,000,000,000",
       "fdpp_op": "3,000,000,000", "fdpp_dtrp": "2,000,000,000", "fdpp_fclt": "-", "fdpp_bsninh": "-", "fdpp_ocsa": "-", "fdpp_etc": "-",
       "bd_intr_ex": "1.0", "bd_intr_sf": "4.0", "bd_mtd": "2029년 12월 05일", "bdis_mthn": "사모",
       "cv_prc": "8,450", "cvrqpd_bgd": "2027년 12월 05일", "cvrqpd_edd": "2029년 11월 05일",
       "act_mktprcfl_cvprc_lwtrsprc": "5,915", "sbd": "2026년 12월 05일", "pymd": "2026년 12월 05일",
       "rpmcmp": "-", "bddd": "2026년 12월 01일"}
CB1_FIX = dict(CB1, rcept_no="20261203000002", bd_fta="6,000,000,000")
RIGHTS = {"rcept_no": "20261202000003", "corp_cls": "Y", "corp_code": "00222222", "corp_name": "부산정밀",
          "nstk_ostk_cnt": "1,000,000", "nstk_estk_cnt": "-", "fv_ps": "500",
          "fdpp_fclt": "10,000,000,000", "fdpp_op": "2,000,000,000", "fdpp_bsninh": "-", "fdpp_dtrp": "-", "fdpp_ocsa": "-", "fdpp_etc": "-",
          "ic_mthn": "주주배정후 실권주 일반공모"}

LISTS = {
    "B001": [
        {"corp_cls": "K", "corp_name": "테스트전자", "corp_code": "00111111", "stock_code": "123450", "report_nm": "주요사항보고서(전환사채권발행결정)", "rcept_no": "20261201000001", "rcept_dt": "20261201"},
        {"corp_cls": "Y", "corp_name": "부산정밀", "corp_code": "00222222", "stock_code": "234560", "report_nm": "주요사항보고서(유상증자결정)", "rcept_no": "20261202000003", "rcept_dt": "20261202"},
        {"corp_cls": "K", "corp_name": "테스트전자", "corp_code": "00111111", "stock_code": "123450", "report_nm": "[기재정정]주요사항보고서(전환사채권발행결정)", "rcept_no": "20261203000002", "rcept_dt": "20261203"},
        {"corp_cls": "K", "corp_name": "무관회사", "corp_code": "00999999", "stock_code": "999990", "report_nm": "주요사항보고서(자기주식취득결정)", "rcept_no": "20261203000009", "rcept_dt": "20261203"},
    ],
    "C006": [{"corp_cls": "E", "corp_name": "소액공모사", "corp_code": "00333333", "stock_code": "", "report_nm": "소액공모공시서류", "rcept_no": "20261204000004", "rcept_dt": "20261204"}],
    "C001": [{"corp_cls": "Y", "corp_name": "부산정밀", "corp_code": "00222222", "stock_code": "234560", "report_nm": "증권신고서(지분증권)", "rcept_no": "20261204000005", "rcept_dt": "20261204"}],
    "C002": [],
}
ADDR = {"00111111": "서울특별시 금천구 가산디지털1로 1", "00222222": "부산광역시 강서구 녹산산단 1", "00333333": "경상남도 김해시 주촌면 1"}

SEIBRO_RED = """<SeibroAPI><vector result="2"><data><result><ISIN value="KR6123451111"/><KOR_SECN_NM value="테스트전자2(사모/전/풋)"/><ERLY_RED_DT value="{d}"/><OPTION_TPCD value="9402"/><ERLY_REDAMT_VAL value="1000000000"/><XRC_BEGIN_DT value="20261101"/><XRC_EXPRY_DT value="20261120"/></result></data><data><result><ISIN value="KR6999990001"/><KOR_SECN_NM value="어떤캐피탈123"/><ERLY_RED_DT value="{d}"/><OPTION_TPCD value="9401"/></result></data></vector></SeibroAPI>"""
SEIBRO_STAT = """<SeibroAPI><vector result="1"><data><result><ISSUCO_CUSTNO value="1"/><KOR_SECN_NM value="테스트전자2(사모/전/풋)"/><SECN_KACD value="1108"/><ISSU_DT value="20241215"/><XPIR_DT value="20271215"/><FIRST_ISSU_AMT value="3000000000"/><ISSU_REMA value="2000000000"/><COUPON_RATE value="0"/><XPIR_GUAR_PRATE value="3"/><RECU_WHCD value="12"/><PARTICUL_BOND_KIND_TPCD value="1"/><OPTION_TPCD value="9402"/></result></data></vector></SeibroAPI>"""

KIND_HTML = """<table><tr><th>회사명</th><th>종목코드</th><th>업종</th><th>주요제품</th><th>지역</th></tr>
<tr><td>테스트전자</td><td>123450</td><td>전자부품 제조업</td><td>센서</td><td>부산광역시</td></tr>
<tr><td>부산정밀</td><td>234560</td><td>특수 목적용 기계 제조업</td><td>장비</td><td>부산광역시</td></tr></table>"""


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, ctype="application/json; charset=utf-8"):
        b = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        if p == "/dart/list.json":
            items = LISTS.get(q.get("pblntf_detail_ty"), [])
            if not items:
                return self.send(json.dumps({"status": "013", "message": "조회된 데이타가 없습니다."}))
            return self.send(json.dumps({"status": "000", "message": "정상", "page_no": 1, "total_page": 1, "total_count": len(items), "list": items}, ensure_ascii=False))
        if p == "/dart/cvbdIsDecsn.json":
            item = CB1 if q.get("bgn_de") == "20261201" else CB1_FIX
            return self.send(json.dumps({"status": "000", "list": [item]}, ensure_ascii=False))
        if p == "/dart/piicDecsn.json":
            return self.send(json.dumps({"status": "000", "list": [RIGHTS]}, ensure_ascii=False))
        if p == "/dart/estkRs.json":
            g = [{"title": "인수인정보", "list": [{"rcept_no": "20261204000005", "actsen": "대표주관회사", "actnmn": "엔에이치투자증권(주)"}, {"actsen": "공동주관회사", "actnmn": "BNK투자증권(주)"}]}]
            return self.send(json.dumps({"status": "000", "group": g}, ensure_ascii=False))
        if p == "/dart/document.xml":
            data = open("tests/fixtures/document_cb.zip", "rb").read()
            return self.send(data, "application/zip")
        if p == "/dart/company.json":
            return self.send(json.dumps({"status": "000", "corp_name": "x", "stock_code": "", "adres": ADDR.get(q.get("corp_code"), ""), "corp_cls": "K"}, ensure_ascii=False))
        if p.startswith("/krx/sto/stk_bydd_trd"):
            rows = [{"ISU_CD": "234560", "ISU_NM": "부산정밀", "TDD_CLSPRC": "13,000", "CMPPREVDD_PRC": "3,000", "FLUC_RT": "30.00", "ACC_TRDVAL": "5,000,000,000"},
                    {"ISU_CD": "345670", "ISU_NM": "평범한회사", "TDD_CLSPRC": "10,000", "CMPPREVDD_PRC": "100", "FLUC_RT": "1.01", "ACC_TRDVAL": "1"}]
            return self.send(json.dumps({"OutBlock_1": rows}, ensure_ascii=False))
        if p.startswith("/krx/sto/ksq_bydd_trd"):
            rows = [{"ISU_CD": "123450", "ISU_NM": "테스트전자", "TDD_CLSPRC": "7,000", "CMPPREVDD_PRC": "-3,000", "FLUC_RT": "-30.00", "ACC_TRDVAL": "9,000,000,000"}]
            return self.send(json.dumps({"OutBlock_1": rows}, ensure_ascii=False))
        if p.startswith("/krx/idx/kospi_dd_trd"):
            return self.send(json.dumps({"OutBlock_1": [{"IDX_NM": "코스피", "CLSPRC_IDX": "4,020.50", "CMPPREVDD_IDX": "24.93", "FLUC_RT": "0.62", "ACC_TRDVAL": "18,200,000,000,000"}, {"IDX_NM": "코스피 200", "CLSPRC_IDX": "548.30", "CMPPREVDD_IDX": "3.89", "FLUC_RT": "0.71"}]}, ensure_ascii=False))
        if p.startswith("/krx/idx/kosdaq_dd_trd"):
            return self.send(json.dumps({"OutBlock_1": [{"IDX_NM": "코스닥", "CLSPRC_IDX": "912.40", "CMPPREVDD_IDX": "-3.10", "FLUC_RT": "-0.34"}]}, ensure_ascii=False))
        if p.startswith("/krx/sto/ksq_isu_base_info"):
            return self.send(json.dumps({"OutBlock_1": [{"ISU_SRT_CD": "123450", "ISU_NM": "테스트전자", "SECT_TP_NM": "벤처기업부"}]}, ensure_ascii=False))
        if p == "/seibro":
            api = q.get("apiId")
            params = dict(x.split(":", 1) for x in q.get("params", "").split(",") if ":" in x)
            if api == "getBondOptionXrcInfo":
                return self.send(SEIBRO_RED.replace("{d}", params.get("ERLY_RED_DT", "")), "text/xml; charset=utf-8")
            if api == "getBondStatInfo":
                return self.send(SEIBRO_STAT, "text/xml; charset=utf-8")
            if api == "getXrcStkStatInfo":
                return self.send('<SeibroAPI><vector result="1"><data><result><BOND_ISIN value="' + os.environ.get("MOCK_RESOLVE_ISIN", "KR6123453333") + '"/><BOND_SECN_NM value="테스트전자3(사모/전)"/><BOND_KIND_NM value="전환사채"/><XRC_PRICE value="8450"/></result></data></vector></SeibroAPI>', "text/xml; charset=utf-8")
            return self.send('<SeibroAPI><vector result="0"></vector></SeibroAPI>', "text/xml")
        if p == "/kind":
            return self.send(KIND_HTML.encode("euc-kr"), "application/vnd.ms-excel")
        self.send_response(404)
        self.end_headers()


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", 9911), H).serve_forever()
