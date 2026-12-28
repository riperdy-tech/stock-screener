'use client';

// ─────────────────────────────────────────────────────────────────────────────
// /help — 繁體中文正文 (Traditional Chinese body)
//
// The Chinese-language version of the handbook sections (welcome → data), same ids and order as
// content-en.tsx. Rendered by page.tsx when the site language is Chinese. The <Term> links and
// glossary popups are localized via lib/glossary-zh.ts. Needs native review.
// The gate reason list is drawn from lib/desk/tone.ts, so it is in English, as on the desk.
// ─────────────────────────────────────────────────────────────────────────────

import { Term } from '@/components/GlossaryTerm';
import { DOOR_COLOR } from '@/lib/desk/doors';
import { FAMILY } from '@/lib/desk/tone';
import { A, Callout, ColourKey, DoorCard, GateReasons, Section, SubHeading } from './help-ui';
import { PipelineDiagram } from './WorkflowDiagram';

export function ChineseHelpBody() {
    return (
        <>
            {/* 歡迎 */}
            <Section id="welcome" title="歡迎 — 這個網站是什麼，以及不是什麼">
                <p>
                    Stockpeak 是一套以網站形式發布的研究系統。每天，一台電腦讀取大約 <b>7,000 檔美國上市股票</b>的財務
                    報告與股價歷史，並把它們縮小成一份簡短的名單。接著由 AI 分析師（雲端 AI 模型）逐家閱讀名單上公司的申報文件，
                    它的分析會顯示在每檔股票的頁面上。本手冊說明每個步驟如何運作、畫面上每個標籤的意義，
                    以及這個系統<i>尚未證明</i>的事。
                </p>
                <Callout kind="warn">
                    <b>這裡不會買賣任何東西，這裡也不是投資建議。</b>這是一套攤開證據的研究系統——一台把數千檔股票縮小
                    到值得 <i>你</i> 花研究時間的少數幾檔的機器。本站不下任何交易單。即使是紙上帳本，也是以真實價格與
                    假設的交易成本模擬。
                </Callout>
                <Callout kind="info">
                    <b>目前狀況</b>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                        <li>
                            主要的紙上帳本是 AI 帳本。它以等權重持有 AI 分析師目前標為「顯著低估」的每一檔股票，
                            包括應要求分析的股票，不只是篩選器的名單。獲得這個標籤時股票進入，失去時離開。
                            目前的紀錄從 2026 年 12 月 22 日開始。它是模擬，不涉及真實資金。
                        </li>
                        <li>
                            AI 分析師閱讀篩選器名單上股票的申報文件。它的分析在每檔股票的頁面上，只有在能算出價值時才附上價值。
                            許多股票沒有價值，許多價值也與市價相差甚遠，所以請先讀分析，再看數字。AI 分析師尚未以報酬評分。
                            請見<A href="#analyst">AI 分析師</A>。
                        </li>
                        <li>
                            先前的判定分析師，連同它的閘門與它的 AI 紙上帳本，在被裁定無效後於 2026 年 10 月停止。它的紀錄仍
                            保留在「績效紀錄」頁面，標示為已停止的分析師所有。請見<A href="#relaunch">運作中、已停止與下一步</A>。
                        </li>
                        <li>
                            AI 分析師讀過的股票，每天都會檢查新聞，AI 帳本的股票優先；可能改變價值的新聞會促成重新閱讀。請見
                            <A href="#followup">讓估值保持最新</A>。真實資金的鏡像已停止；本站絕不交易。
                        </li>
                        <li>
                            這裡的一切都尚未被證明。AI 帳本運行的時間太短，什麼都還說明不了，AI 分析師也尚未以報酬評分。請見
                            <A href="#validation">系統如何被驗證</A>。
                        </li>
                    </ul>
                </Callout>
                <p>
                    帶有 <span className="border-b border-dotted border-accent/50 font-semibold text-accent">點狀底線</span>的
                    字是技術詞彙。點擊即可不離開頁面看到解釋。所有詞彙的完整、可搜尋索引在
                    <A href="#glossary">詞彙表</A>區段。
                </p>
            </Section>

            {/* 流程 */}
            <Section id="pipeline" title="每天的流程 — 從經濟到已評分的紀錄">
                <p>
                    畫面背後是一條六步驟的鏈條。順序是強制的，每一步只把一個資料檔交給下一步，讓過時或殘缺的資料無法悄悄
                    污染名單。雲端部分依排程透過 <Term term="github-actions" /> 重新執行。用白話來說：
                </p>
                <ol className="list-decimal space-y-2 pl-5">
                    <li>
                        <b>總體 — 經濟天氣。</b>一個獨立的引擎讀取美國經濟資料（<Term term="fred" />），並發布經濟背景
                        與分析師用來折現的資金成本數字。這是背景資訊，不是對市場的判斷。請見
                        <A href="#macro">總體引擎</A>。
                    </li>
                    <li>
                        <b>篩選器 — 決定分析師讀什麼。</b>申報文件、股價與分析師預測進來。安全過濾器剔除沒人能合理買進
                        的股票，四道<Term term="door" />——複利成長、價值落差、趨勢領頭、穩健價值——為剩下的股票評分，最好的案例
                        進入名單，再由等級加以分類。它的工作是決定分析師有限的時間要花在哪裡。請見
                        <A href="#screen">量化篩選</A>與<A href="#bands">等級、否決與警告</A>。
                    </li>
                    <li>
                        <b>分析師 — 逐檔閱讀。</b>AI 分析師是雲端 AI 模型（Gemini，以 Claude 為備援），一次閱讀一家名單上
                        公司的申報文件，並依主題寫出主張；程式碼會把每項主張對照申報文件檢查。在申報文件允許的情況下，
                        程式碼會根據 AI 分析師的選擇算出價值。請見<A href="#analyst">AI 分析師</A>。
                    </li>
                    <li>
                        <b>閘門 — 先前分析師的檢查（已停止）。</b>程式碼會重新審視先前分析師的每個判定，並附上原因標示為
                        被擋下與否。它隨著該分析師一起停止；這一節保留作為紀錄。請見<A href="#gate">閘門</A>。
                    </li>
                    <li>
                        <b>跟進 — 每日關注。</b>已讀過的股票，每天都會檢查新的申報文件與新聞，重要的內容會促成重新閱讀。
                        它本身絕不賣出任何東西。請見<A href="#followup">讓估值保持最新</A>。
                    </li>
                    <li>
                        <b>評分 — 為紀錄評分。</b>紙上的 AI 帳本每天對照基準標記，旁邊還有對照帳本與你自己的
                        持股。先前分析師的判定曾拿之後的股價來評分；AI 分析師尚未以報酬評分。請見<A href="#track">績效紀錄</A>。
                    </li>
                </ol>
                <PipelineDiagram />
                <p>
                    一切皆 <Term term="point-in-time" />：每個記錄的訊號只用當下確實存在的資訊。這個紀律正是績效紀錄值得
                    一讀的原因。
                </p>
            </Section>

            {/* 股票 */}
            <Section id="desk" title="如何閱讀「股票」頁面">
                <p>「股票」頁面是一張表：先是篩選器的今日名單，接著是 AI 分析師讀過的其他股票。</p>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>上方的方框</b>依估值標籤劃分表格，各附檔數。點一下即可只看那些股票。</li>
                    <li><b>篩選條件</b>可依類股、找出該股票的篩選方式或名稱縮小範圍。</li>
                    <li><b>欄位標題</b>讓表格依該欄排序；再點一次則反向排序。</li>
                    <li><b>名單如何產生</b>會展開從全部美國股票到今日名單的各個步驟。剔除股票的步驟會說明原因。</li>
                </ul>
                <p>
                    每一列顯示公司、今天的股價、我們的價值以及它比股價高或低多少、標籤、分析師目標價、市值、類股，以及找出該股票的
                    篩選方式。不在今日名單上的股票是先前讀過或應要求讀過的。被安全過濾器剔除的股票會附上原因。名單是一組值得你花
                    研究時間的股票，不是買進清單。
                </p>

                <SubHeading>AI 分析師的價值與範圍</SubHeading>
                <p>
                    當程式碼能根據 AI 分析師的選擇算出價值時，個股頁面會對照今天的股價顯示三個價值：依預測本身算出的
                    價值（中間值），以及第 25 與第 75 百分位。程式碼把過去數百家相似公司實際發生的情況套用到預測上，得出這兩個
                    百分位：四分之一的情況低於低值，四分之一高於高值。與股價相差很大的價值會被標註，因為輸入可能有誤：請先讀分析。有些公司目前還無法估值，這時會顯示原因而不是數字。
                    所顯示的股價是篩選器評分時用的那個，並註明它所屬的交易日。
                </p>
                <p>標籤比較中間價值與股價：</p>
                <ul className="list-disc space-y-1 pl-5">
                    <li>
                        <b>顯著低估</b> — 屬於低估，並通過更嚴格的檢驗：差距大、多數情況也高於股價，而且兩次獨立估值結果一致。AI
                        帳本持有這些股票。
                    </li>
                    <li><b>低估</b> — 我們的價值比股價高出超過 15%。</li>
                    <li><b>合理估值</b> — 我們的價值與股價相差在 15% 以內。</li>
                    <li><b>高估</b> — 我們的價值比股價低超過 15%。</li>
                    <li><b>未估值</b> — 無法算出價值。</li>
                </ul>
                <p>標籤描述的是我們的估計，並不表示股價會走向我們的價值，也不是買賣建議。</p>

                <SubHeading>個股頁面</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>總覽</b> — 標籤、股價與我們的價值及分析師目標價的對照、股價走勢圖、主要重點與風險，以及關鍵數據。</li>
                    <li><b>估值</b> — 價值背後的預測，兩次獨立結果各自逐年列出。「原因」會展開理由與申報文件的引文。</li>
                    <li><b>分析</b> — AI 分析師在申報文件中的發現，依主題排列。「來源」會展開所依據的句子。</li>
                    <li><b>新聞</b> — 上次閱讀之後檢查過的標題，以及每則標題與分析中哪一點相關。</li>
                    <li><b>更多</b> — 這檔股票如何進入名單、股價所預期的、先前的判定、持有它的紙上帳本，以及原始報告。</li>
                </ul>
                <p>
                    頁首的<b>更多 → 隨選分析</b>是申請表單，並附應要求讀過的股票清單。
                </p>

                <SubHeading>顏色說明 — 一種顏色只代表一種意思</SubHeading>
                <ColourKey
                    rows={[
                        { name: '藍色', text: '名單：股票在篩選中走了多遠。你選取的項目與連結也以藍色標示。' },
                        { name: '紫色', text: 'Quality：高品質的企業，以及支撐它的分數。' },
                        { name: '藍綠色', text: 'Value：相對已實現的成長而言便宜，以及支撐它的分數。' },
                        { name: '粉紅色', text: 'Trend：強勁而穩定的價格趨勢。' },
                        { name: '綠色', text: '好：低估、獲利、通過閘門的判定。' },
                        { name: '中性墨色', text: '合理：價格位於價值區間內。' },
                        { name: '珊瑚色', text: '不好：高估、虧損。' },
                        { name: '琥珀色', text: '警告，需要細看：過期的時間戳、通知、暫停買進、一半或四分之一部位。' },
                        { name: '灰色', text: '不算數：被擋下的判定、被否決的股票、沒有資料。' },
                    ]}
                />
                <p>
                    每個有顏色的狀態也都附有文字或符號，所以顏色絕不會是唯一的訊號。
                </p>
            </Section>

            {/* 總體 */}
            <Section id="macro" title="總體引擎 — 經濟背景">
                <p>
                    一個獨立的引擎讀取美國經濟的狀態，並把判讀發布在 <A href="/macro">Macro</A> 頁面。它的數字只來自{' '}
                    <Term term="fred" />；新聞只作為故事的脈絡，絕不轉成數字。
                </p>
                <SubHeading>Macro 頁面顯示什麼</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>景氣情境與它的機率</b>，以「情境，p % — 強度標籤」的形式作為標題。底下是五個經濟季節——
                        goldilocks、reflation、tightening、stagflation、recession——各自的機率（見{' '}
                        <Term term="probability-vector" />）。單一標籤只是摘要，不驅動任何數字。
                    </li>
                    <li>
                        <b>強度標籤。</b>來自引擎的信心程度：低於 0.10 是「訊號弱，僅供參考」；0.10 到 0.30 是「訊號
                        中等」；高於 0.30 是「訊號明確」。
                    </li>
                    <li>
                        <b>原因</b>——七個面向（成長、通膨、政策、信用與流動性、殖利率曲線、貨幣流動性、房市）中，哪些
                        支持或反對這個情境。
                    </li>
                    <li>
                        <b>衝擊警示</b>——針對恐慌、信用、利率、油價、美元、就業與通膨的七個警報（
                        <Term term="shock-register" />），啟動中的會標示出來，資料健康警告則完整列出。
                    </li>
                    <li>
                        <b>資金成本</b>——市場隱含的股權風險溢酬（連同它在自身歷史中的位置）與隱含的{' '}
                        <Term term="cost-of-equity" />，若已劣化會有標記。這就是分析師所採用的折現率基準。
                    </li>
                </ul>
                <SubHeading>什麼是開啟的，什麼是關閉的</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>關閉：類股傾斜。</b>總體判讀可以把更多名單名額給適合當前經濟的類股，但它的選類股能力沒有通過
                        事先登記的檢驗，所以這個判讀尚未證明自己能挑選類股。每個類股都得到相同的{' '}
                        <Term term="sector-quota" />。
                    </li>
                    <li>
                        <b>僅供參考：動盪旗標。</b>恐慌指數（VIX）達到 30 或更高時亮起。它僅供參考顯示；沒有任何真實資金的
                        帳本或部位大小會讀取它。
                    </li>
                    <li>
                        <b>僅供參考：以註明日期的事實呈現情境。</b>情境以註明日期的事實顯示，而不是預測。有一個僅限紙上的帳本，
                        即依風險撥盤月度決定運作的 Equal 帳本，依循這個撥盤；沒有任何真實資金的帳本依循它。
                    </li>
                </ul>
                <Callout kind="info">
                    總體判讀是背景，不是對市場的判斷。它使用的是事後修正過的經濟資料，不是當時可得的（point-in-time）
                    資料。總體時間戳若超過 45 天，會變成琥珀色並標示已過期。
                </Callout>
            </Section>

            {/* 篩選 */}
            <Section id="screen" title="量化篩選 — 四道門">
                <p>
                    篩選不會把一切混成單一分數。一家公司可以因為出色、因為被錯誤定價，或因為處於強勁而穩定的上升趨勢而
                    值得注意——把這些平均成一個數字，哪一種都描述不好。所以有四道<Term term="door" />。股票只需通過一道。
                    篩選的工作是決定分析師讀什麼，讓分析師的時間不會花在從來不值得的公司上。
                </p>
                <div className="space-y-3">
                    <DoorCard color={FAMILY.quality} title="第 1 道門 — Quality（品質・複利成長）">
                        真正賺錢、持續成長、股價上漲的公司。它混合<Term term="quality" />與
                        <Term term="momentum" />，其中品質的比重最大。
                    </DoorCard>
                    <DoorCard color={FAMILY.value} title="第 2 道門 — Value（價值・價值落差）">
                        相對於自己已證明的成長而顯得便宜的公司：價格要求的成長低於公司實際交出的成績（
                        <Term term="expectations-gap" />），而且這檔股票在<Term term="value" />上便宜。
                        <b>下殺刀鋒底線</b>會把急劇下跌的股票擋在外面，因為便宜卻還在下跌，還算不上便宜貨。
                    </DoorCard>
                    <DoorCard color={FAMILY.momentum} title="第 3 道門 — Trend（趨勢・趨勢領頭股）">
                        前兩道門會漏掉的強勁而穩定的上升趨勢——例如整個類股的榮景。最多 20 個額外名額，每個產業群組最多 5
                        個。候選股必須有獲利、規模合理，分析師預測不能在下滑，而且必須是穩定地攀升，而不是靠某一個幸運的月份。
                        除非標為「顯著低估」，AI 分析師不會再重新閱讀這些股票。
                    </DoorCard>
                    <DoorCard color={DOOR_COLOR.steady} title="第 4 道門 — Steady value（穩健價值股）">
                        相對所屬類股便宜，股價沒有強勁動能；利潤率不在高峰，營收未衰退。在觀察清單上最多增加 50
                        個額外名額，不會列入立即研究；每個產業最多 3 個、每個類股最多 10 個。AI
                        分析師近期估值低於股價或無法估值的股票會讓出名額。
                    </DoorCard>
                </div>
                <SubHeading>各道門如何競爭</SubHeading>
                <p>
                    前兩道門各自把分數換算成<Term term="percentile" />，股票以兩者中較好的那個來競爭。
                    <Term term="champion" />——在兩道門都位居前 10% 的股票——會得到 +2 的小加分，因為同時出色又便宜很罕見。
                    下殺中的刀鋒不能成為冠軍股。在「股票」頁面上，「篩選方式」欄顯示把一檔股票列入名單的那道門。
                </p>
                <SubHeading>留在名單上的力量</SubHeading>
                <p>
                    已在名單上的名稱，要明顯掉出才會被移除。這稱為 <Term term="hysteresis" />：排名在 60 名以內時留在
                    Research now，排名在 150 名以內時留在名單上。沒有這個緩衝，卡在切線上的股票會隨著每次小幅價格波動進進出出。
                </p>
                <SubHeading>公平的比較</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        大多數評分是<Term term="sector-neutral" />——銀行與銀行競爭，不與軟體公司競爭——而且任何類股都不得
                        占名單的 18% 以上。
                    </li>
                    <li>
                        <Term term="momentum" />是例外，而且是有用的例外：它也會對照整個市場來解讀，因此帶動整個類股的榮景會
                        保持可見，而不是顯得平凡。
                    </li>
                    <li>
                        對於現金流隨景氣循環波動的週期性企業（石油、天然氣、採礦、航運等），篩選使用多年的現金流平均
                        （石油、天然氣與採礦為<b>8 年</b>，其他週期性企業為<b>3 年</b>），而不是單一一年的好壞。
                    </li>
                </ul>
                <SubHeading>類股傾斜已關閉</SubHeading>
                <p>
                    每個類股都得到相同的基本<Term term="sector-quota" />，也就是名單名額。總體引擎可以把額外名額給適合當前
                    經濟的類股，但它的選類股能力尚未證明自己，所以傾斜被關閉，直到它證明自己為止。
                </p>
            </Section>

            {/* 等級 */}
            <Section id="bands" title="等級、否決與警告">
                <p>
                    篩選的結果是四個<Term term="band" />。前兩個合起來就是名單：
                </p>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>RESEARCH NOW</b> — 名單的頂端，大約前 50 到 60 檔。今天值得你花研究時間。</li>
                    <li><b>WATCHLIST</b> — 名單的其餘部分，整份名單共約 150 檔。這是篩選自己的等級名稱，不是判定。</li>
                    <li><b>PASS</b> — 有評分，但不在名單上。</li>
                    <li><b>VETOED</b> — 被安全過濾器剔除。沒有等級，原因寫在「股票」頁面上它的名稱下方。</li>
                </ul>
                <SubHeading>什麼會剔除一檔股票</SubHeading>
                <p>
                    <Term term="veto" />是在各道門評分任何東西之前就套用的硬性取消資格。原因有：股票無法交易、規模太小或
                    成交太清淡、沒有可用的申報基本面、是空殼公司、有長期營運虧損並伴隨沉重債務，或同時出現兩個
                    <Term term="forensic" />紅旗。最後兩項只適用於市值低於 100 億美元的公司。
                </p>
                <SubHeading>什麼只會警告</SubHeading>
                <p>
                    對大型公司，鑑識檢驗是<b>警告</b>：<Term term="beneish" />（疑似操縱盈餘）、
                    <Term term="accruals" />（獲利沒有現金支撐）、Altman Z（財務困境分數）與因發行股票而造成的大量
                    <Term term="dilution" />。警告絕不會剔除市值 100 億美元以上的股票。對較小的公司，只有兩個紅旗同時
                    出現時才會被剔除。這可以避免快速成長的領頭股因為看起來不尋常而被踢出，同時仍把警告顯示給你，讓你可以
                    仔細看看。
                </p>
                <SubHeading>備註不是警告</SubHeading>
                <p>
                    資料備註——例如某檔股票的動能是用月股價算出來的，或它最新的年報已經很舊——描述的是一個數字是如何建立
                    的。它們對公司沒有任何負面的意思，也絕不會剔除股票。
                </p>
                <Callout kind="tip">
                    原則是 <i>annotate, never silently gate（加註，絕不悄悄設卡）</i>：只要可能，疑慮就以附帶原因的旗標
                    顯示，讓你看得到，而不是悄悄把股票刪掉。
                </Callout>
            </Section>

            {/* 分析師 */}
            <Section id="analyst" title="AI 分析師 — 今天，以及先前的判定分析師">
                <Callout kind="info">
                    <b>今天運作中的分析師是 AI 分析師。</b>它是雲端 AI 模型：Gemini，以 Claude 為備援。對篩選器名單上的每檔
                    股票，它閱讀該公司的 SEC 申報文件，並依主題寫出主張，例如商業模式、財務健全度、競爭地位、成長與風險。
                    程式碼會把每項主張對照申報文件的文字檢查，個股頁面會顯示有幾項主張已獲證實。在申報文件夠完整時，
                    程式碼會根據 AI 分析師的選擇算出中間值以及第 25 與第 75 百分位，但只有在 AI 分析師的兩次執行一致時才會如此；否則不顯示
                    價值，並說明原因。與股價相差很大的價值會被標註：請先讀分析，再看數字。AI 分析師的分析是研究材料，不是買進或
                    賣出的呼籲，而且 AI 分析師尚未以報酬評分。也可以在 On-demand 頁面申請某檔股票。
                </Callout>
                <Callout kind="warn">
                    <b>本節其餘部分，以及關於關鍵分歧、閘門與每日跟進的各節，描述的是先前判定分析師的設計。</b>該分析師在
                    被裁定無效後，於 2026 年 10 月停止。這些文字保留下來，作為它的判定是如何產生的紀錄。
                </Callout>
                <p>
                    名單上的股票曾由先前的 AI 分析師深入估值——就像取得一份審慎的第二意見。工作被分開，讓每個部分做它擅長的事：
                </p>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>AI 負責研究</b>，閱讀公司自己的申報文件與附有出處的網路資料，並選定每一項估值輸入。它跑在本機
                        模型（<Term term="llm" />）上，而不是雲端服務。
                    </li>
                    <li>
                        <b>Python 負責每一項計算。</b>AI 是好分析師，卻是不可靠的計算機，所以沒有任何數字交給它的算術。
                    </li>
                    <li>
                        <b>程式碼檢查答案</b>，對照外部錨點：專業分析師的預測與他們的目標價範圍（
                        <Term term="street-fence" />）。
                    </li>
                </ul>
                <SubHeading>判定是相對於區間的方向</SubHeading>
                <p>
                    每檔股票以獨立的執行來估值，每次可用的執行都以一個對企業價值的估計作結。判定建立在幾次執行之上，會
                    印在每一列上（「n of m usable」），絕不假設。判定就是今天的股價相對於整個
                    <Term term="iv-band" />的位置：
                </p>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>低估</b> — 股價低於整個區間，且安全邊際至少 10%：每一次執行都說它更值錢。</li>
                    <li><b>高估</b> — 股價高於整個區間，且安全邊際至少 10%：每一次執行都說不要買。</li>
                    <li><b>FAIR</b> — 股價位於區間內，或安全邊際太薄。不確定性涵蓋了價格：沒有優勢。這是一個決定，不是拒絕。</li>
                    <li><b><Term term="not-usable" /></b> — 沒有完整的估值。這是故障，絕不會被顯示為判定。</li>
                </ul>
                <p>
                    只有一次執行時，會顯示為一個點而不是一段範圍，且部位大小受到上限。區間較寬代表各次執行意見分歧，這會讓
                    部位大小建議變小。部位大小建議取四個區間中最保守的一個——各次執行分歧、安全邊際、分析師自己的信心，以及
                    總體動盪旗標——個股頁面印出的上限是天花板，不是建議。請見 <Term term="position-sizing" />。
                </p>
                <SubHeading>時機，以及什麼會證明它是錯的</SubHeading>
                <p>
                    便宜不等於現在。<Term term="entry-timing" />是另一個獨立的判斷——現在買進、等待動能或避開——並附有會
                    翻轉這個判斷的條件。而且在任何部位存在之前，每個判定都會以可檢查的規則事先寫下什麼會證明它是錯的（見{' '}
                    <Term term="thesis-status" />）。
                </p>
                <Callout kind="warn">
                    <b>目前狀態。</b>先前的分析師已停止。它的判定被裁定無效，已被排除在「股票」頁面之外，這一切都不是績效紀錄。
                    目前沒有在產生這類新判定。請見 <Term term="rebuilt-analyst" />。
                </Callout>
            </Section>

            {/* 關鍵分歧 */}
            <Section id="crux" title="關鍵分歧 — 股價錯估了什麼">
                <Callout kind="warn">
                    本節描述的是已停止的先前判定分析師。AI 分析師的分析不使用關鍵分歧。
                </Callout>
                <p>
                    買進或賣出的判斷必須指出今天股價所錯估的<b>那一個輸入</b>。那就是<Term term="crux" />。它把「分析師說
                    低估」變成一個你可以檢查的主張。
                </p>
                <SubHeading>同一個輸入的兩個數字</SubHeading>
                <p>
                    取估值的某一個輸入——第 3–5 年的成長率、股權成本、成長衰退的時間長度、新資本的報酬率。
                    <Term term="price-implied">價格所隱含的數值</Term>，就是模型要剛好落在今天股價上，該輸入所需要有的
                    值。分析師的值，則是它相信該輸入是多少。兩者之間的差距，就是與市場的分歧。
                </p>
                <SubHeading>由程式碼檢查的引文</SubHeading>
                <p>
                    分析師必須用公司申報文件的引文來支持自己的數字，程式碼會把每一則引文對照指定來源檢查。無法逐字找到的
                    引文不算數。
                </p>
                <SubHeading>沒有有效的關鍵分歧就是 FAIR</SubHeading>
                <p>
                    無法指出有效關鍵分歧的判斷不會得到方向：判定被維持在 FAIR，個股頁面會寫「No valid stated disagreement
                    → verdict held at FAIR」。閘門對同一件事也有自己的原因，
                    <code className="font-mono text-[13px]">directional_without_valid_crux</code>。
                </p>
                <SubHeading>在個股頁面上</SubHeading>
                <p>
                    「股價錯估了什麼」會把每個輸入畫在一條數線上，附有兩個標記——價格所隱含的值，與分析師的值——接著以引文
                    呈現分析師的理由，以及說明所述分歧是否經過驗證（「crux valid」）、輸入是否維持預設值的旗標。如果沒有任何
                    其他單一輸入能解釋股價，會有一行文字說明。關鍵分歧用來解釋判定，並不預測任何事。
                </p>
            </Section>

            {/* 閘門 */}
            <Section id="gate" title="閘門 — 哪些判定算數">
                <Callout kind="warn">
                    本節描述的是已停止的先前判定分析師。沒有新的判定通過閘門。
                </Callout>
                <p>
                    判定寫出之後，程式碼會在每次資料重建時重新檢查它。判定必須通過<Term term="gate">閘門</Term>才算數。
                    每個判定都會標示是否<Term term="actionable" />（是或否），當答案為否時，個股頁面會用白話列出
                    <Term term="gate-reason" />。沒通過的判定仍然連同原因被發布並顯示，但它絕不會成為建議，也絕不會進入 AI
                    紙上帳本。
                </p>
                <p>閘門可以給出的每一個原因，以及個股頁面使用的措辭：</p>
                <GateReasons />
                <p>
                    一個判定可以有不只一個原因。本站在每種語言下都以英文顯示這些原因，所以措辭完全一致。
                </p>
                <Callout kind="info">
                    被擋下的判定不會被刪除。它仍會顯示在<i>被閘門擋下</i>之下，作為說過什麼、以及為什麼不算數的紀錄。通過
                    閘門代表判定被允許算數，並不證明判定是對的。
                </Callout>
            </Section>

            {/* 跟進 */}
            <Section id="followup" title="讓估值保持最新">
                <p>AI 分析師讀過的股票，遇到下列任一情況就會重新閱讀：</p>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>新的報告。</b>公司提交新的年報或季報。</li>
                    <li>
                        <b>重要的新聞。</b>每天檢查所有已讀過股票的新聞標題，AI 帳本的股票優先。
                        可能改變價值的新聞會促成重新閱讀。檢查過的標題列在該股票的「新聞」分頁。
                    </li>
                    <li>
                        <b>時間。</b>大約 30 天後重新閱讀；若我們認為它高估，且股價仍高於我們的價值，則在 90 天後重新閱讀。
                    </li>
                </ul>
                <p>
                    檢查本身絕不賣出任何東西，也絕不改變標籤。只有重新閱讀才會改變標籤，而 AI 帳本跟隨標籤。
                </p>
            </Section>

            {/* 上線 */}
            <Section id="relaunch" title="運作中、已停止與下一步">
                <p>截至 2026 年 12 月底，系統各部分的狀態：</p>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>運作中。</b>篩選器與它的每日評分；AI 分析師的閱讀；新聞與新申報文件的每日檢查；以及每天以紙上方式
                        標記的 AI 帳本。
                    </li>
                    <li>
                        <b>已停止。</b>先前的判定分析師與它的閘門。它的紀錄在「績效紀錄」頁面的最下方。
                    </li>
                    <li><b>關閉。</b>真實資金的鏡像已停止。本站絕不交易。</li>
                    <li>
                        <b>尚未得知。</b>AI 帳本是否比基準做得更好。這需要好幾個月的紀錄。
                    </li>
                </ul>
                <SubHeading>先前的 AI 紀錄</SubHeading>
                <p>
                    先前分析師的紀錄沒有重置，因為該分析師並未再次上線。它保留在「績效紀錄」頁面，收合並加上標示，
                    而且不容許任何結論（<Term term="record-reset" />）。
                </p>
            </Section>

            {/* 績效紀錄 */}
            <Section id="track" title="績效紀錄 — 誠實的量尺">
                <p>
                    系統不展示討好人的<Term term="backtest" />，而是每天對 AI 帳本進行{' '}
                    <Term term="paper-trading" />，使用真實價格與假設的<Term term="transaction-costs" />。如果系統錯了，
                    這個頁面會說出來。這裡的每個數字都是紙上（模擬）的，而且涵蓋的期間很短。
                </p>
                <SubHeading>紙上帳本</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>AI 帳本</b> — 以等權重持有每一檔標為「顯著低估」的股票，包括應要求讀過的股票。獲得這個標籤時股票
                        進入，失去時離開。目前的紀錄在價值計算方式變更後，從 2026 年 12 月 22 日開始；在那之前的紀錄仍保存，
                        但不顯示。
                    </li>
                    <li>
                        <b>設限的 AI 帳本</b> — 這些股票中最多 25 檔，各 4%，並對類股、規模與成交量設限。
                    </li>
                    <li>
                        <b>程式基準線</b> — 只用篩選器的程式碼，不含 AI。其選股在 2026 年 10 月中旬停止更新。
                    </li>
                    <li>
                        <b>對照組</b> — 篩選器排為 Research now 的每一檔股票，不含 AI（<Term term="control-book" />），
                        自 2026 年 6 月起。
                    </li>
                    <li>
                        <b>我的帳本</b> — 你自己儲存的持股，像基金一樣追蹤（<Term term="unitization" />），讓追加資金絕不會
                        造成績效假象。需要登入。
                    </li>
                </ul>
                <p>
                    表格列出各帳本的報酬、相對 QQQ 的表現、最大回撤、勝率、股票檔數與紀錄天數。「規則」會展開該帳本的完整規則。
                    <Term term="sharpe-ratio" />與<Term term="cagr" />要滿 60 個交易日後才會出現在那裡（
                    <Term term="observations" />），因為只有幾週資料的年化比率只是雜訊。
                </p>
                <SubHeading>100 的成長、持股與交易</SubHeading>
                <p>
                    圖表讓每條線在 AI 帳本的第一天從 100 起算，方便比較帳本與基準（<Term term="qqq" />、<Term term="spy" />、
                    <Term term="iwm" />與其他幾個）。選擇較長的區間可看到更多歷史；「圖表選項」會以另一個成本重新計算每一筆
                    交易。圖表下方是 AI 帳本的持股、附原因的每一筆交易，以及已結清的交易。
                </p>
                <SubHeading>先前分析師的計分板</SubHeading>
                <p>
                    收合在頁面最下方。它是已停止分析師的紀錄，對尚未以報酬評分的 AI 分析師沒有任何說明。它統計已評分與仍待評分
                    的判定數量（<Term term="graded-pending" />）。在沒有任何判定來自有效分析師的期間，不顯示平均報酬。
                </p>
                <SubHeading>誠實的規則</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li>交易發生在<b>訊號之後的第一個收盤價</b>，因為訊號只有在存在之後才能據以行動。</li>
                    <li>每筆交易都包含成本。</li>
                    <li>基準使用與交易相同的日期。</li>
                </ul>
                <SubHeading>如何解讀</SubHeading>
                <ul className="list-disc space-y-2 pl-5">
                    <li><b>對照帳本 vs QQQ</b> — 唯有選股打敗<Term term="benchmark" />QQQ，選股才算有效。</li>
                    <li><b>AI 帳本 vs 基準與對照帳本</b> — 只有當 AI 帳本打敗基準（SPY、QQQ）與對照帳本時，AI 分析師的申報文件檢查才算物有所值。這還沒有被衡量：目前的紀錄從 2026 年 12 月 22 日才開始。</li>
                    <li><b>我的帳本 vs 其他</b> — 你自己的偏離會以<Term term="behavior-gap" />的形式顯現。</li>
                </ul>
                <Callout kind="info">
                    <Term term="not-yet-proven">尚未證明。</Term>這個頁面上沒有任何東西顯示系統能打敗市場。
                </Callout>
            </Section>

            {/* 投資組合 */}
            <Section id="portfolio" title="我的投資組合 — 檢查你自己的持股">
                <p>
                    Portfolio 頁面是為你的<b>實際</b>持股而設。加入股票代號與金額（美元），或貼上券商匯出的資料。除非你登入，
                    否則只會儲存在這個瀏覽器中。
                </p>
                <p>
                    每一筆持股旁邊是今天的股價、我們的價值、兩者的差距與標籤，和「股票」頁面上的數字相同。「未涵蓋」代表篩選器
                    與 AI 分析師都沒有這檔股票。單一類股超過總額的 25% 時會出現警告。「儲存並追蹤」需要登入，並會餵給
                    <A href="#track">績效紀錄</A>上的我的帳本。標籤描述我們的估計，絕不是對你的建議。
                </p>
                <Callout kind="info">
                    這個頁面沒有配置計畫。本站不再替你建立投資組合——舊的凱利規模帳本與主題配置已經退役。至於目前還剩下哪些
                    部位大小指引，請見 <Term term="position-sizing" />。
                </Callout>
            </Section>

            {/* 封存區 */}
            <Section id="lenses" title="封存區 — 保留供參考的已退役頁面">
                <p>
                    頁首的<b>更多 → 封存</b>之下是本站舊版本留下的頁面，每個都標示為已退役（retired）：
                    <A href="/lenses">舊版鏡頭</A>（百倍股與 Reverse 篩選）、AI 封存區與 YouTube 策略。它們只是保留供參考。
                    它們<b>不是</b>現行系統，「股票」頁面上沒有任何東西是用它們建立的。
                </p>
            </Section>

            {/* 驗證 */}
            <Section id="validation" title="系統如何被驗證">
                <p>四個習慣讓系統保持誠實：</p>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>先有規則，再有結果。</b>通過／不通過的規則在看到結果之前就寫下，所以事後無法為了好看而調整
                        （那就會是 <Term term="overfitting" />）。
                    </li>
                    <li>
                        <b>為判定評分。</b>評分器會拿 30、91、182 與 365 天內的股價表現，對照 <Term term="iwm" />、
                        <Term term="spy" />與 QQQ，檢查每個判定。一個期間只有在完全過去之後才會被評分，基準使用與判定相同的
                        日期，而且同一檔股票的重複判定被視為彼此相關，而非獨立。
                    </li>
                    <li>
                        <b>一個對照組。</b>最尖銳的問題是：AI 分析師的閱讀有沒有在篩選之上多帶來什麼。誠實的尺度是基準（SPY、QQQ）
                        與對照帳本（以等權重持有篩選器名單）：如果 AI 帳本打不贏它們，AI 分析師的申報文件檢查就沒有為選股多帶來
                        什麼。這個比較還沒有被衡量。
                    </li>
                    <li>
                        <b>紙上帳本。</b><A href="#track">績效紀錄</A>的帳本每天以真實價格與假設成本交易。
                    </li>
                </ul>
                <p>
                    負面的結果也會公布。總體的類股傾斜沒有通過檢驗而被關閉，總體頁面也如實說明。
                </p>
                <Callout kind="warn">
                    <b>尚無結論。</b><Term term="not-yet-proven" />：至今被評分的每個判定都來自先前的分析師，而它已被裁定無效，
                    AI 分析師也尚未以報酬評分。要等 AI 帳本累積足夠月數的標記，才能對任何一方得出結論。
                </Callout>
            </Section>

            {/* 資料 */}
            <Section id="data" title="資料從哪裡來，以及系統狀態">
                <ul className="list-disc space-y-2 pl-5">
                    <li><Term term="sec-filings" /> — 透過 <Term term="company-facts" /> 取得的 10 年申報當下原貌基本面（品質、鑑識警告與已證明成長的基準事實），以 <Term term="point-in-time" /> 方式保存。</li>
                    <li><Term term="yahoo-finance" /> — 股價、分析師<Term term="estimates" />與覆蓋情況。</li>
                    <li><Term term="fred" /> — 總體引擎背後的美國經濟序列。</li>
                    <li>新聞 — 只作為敘事脈絡。絕不轉成數字。</li>
                </ul>
                <SubHeading>兩個時鐘</SubHeading>
                <p>
                    評分鏈在平日於雲端重新執行好幾次，收盤後也會更新。雲端排程可能延遲，所以每個檔案都帶有自己的時間戳。
                    AI 分析師則另外執行，依自己的時鐘發布它的分析。
                </p>
                <SubHeading id="health">系統狀態</SubHeading>
                <p>
                    每個頁面頂端列下方的那一行，回答的是「有沒有什麼過期或壞掉了？」：
                </p>
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <b>三個時間戳</b> — <i>prices as of</i>（價格所屬的交易日）、<i>book scored</i> 與
                        <i>AI analysis</i>（它最新的發布）。時間戳超過預期時效時，會變成帶有 ● 的琥珀色：收盤後更新超過 3 天時是
                        價格，超過 36 小時是名單，超過 14 天是 AI 分析。
                    </li>
                    <li>
                        <b>狀態點</b> — 一切正常時是綠色。時間戳過期、折現率不是來自總體基準，或總體判讀劣化時是琥珀色。
                        鏈條自己的完整性檢查失敗，或最近 7 天內有錯誤警示時是紅色。
                    </li>
                    <li>
                        <b>右側的總體標籤</b> — 顯示情境、它的機率、強度標籤與股權成本，連結到 <A href="/macro">Macro</A>。
                        超過 45 天的總體時間戳會變成琥珀色。
                    </li>
                </ul>
                <p>
                    點擊狀態點會開啟狀態抽屜。它是唯讀的：Freshness（每個時間戳與其預期週期）、Analyst（狀態、基線進度，
                    以及真實資金鏡像已停止）、Alerts（來自紙上帳本的警示）與 Checks（鏈條的完整性檢查、折現率來源、總體
                    警告與跟進狀態）。載入失敗的檔案會顯示為未載入，而不是失敗。抽屜裡沒有任何操作控制。
                </p>
            </Section>
        </>
    );
}
