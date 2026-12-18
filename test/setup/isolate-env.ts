/* Тесты описывают поведение пакета вне дорожки. В поде дорожки (lane) окружение несёт HOSTSTACK_*,
 * и applyHostStackEnvOverrides перебивает ими опции defineHostStackConfig: dbBase, порты, Redis
 * становятся дорожечными, и ассерты на значения по умолчанию падают. Тесты своих HOSTSTACK_* не ставят,
 * поэтому до загрузки наборов окружение очищается от них целиком. */
for (const key of Object.keys(process.env)) {
  if (key.startsWith('HOSTSTACK_')) delete process.env[key]
}
