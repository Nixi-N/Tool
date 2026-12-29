// X / Twitter 本地拦截 /1.1/promoted_content/* 广告日志（Surge 兼容版）
(function () {
  var url = ($request && $request.url) ? $request.url : '';
  console.log('X 去广告：拦截广告日志 ' + url);
  $done({
    response: {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: '{}'
    }
  });
})();
