var route = "./views/plaintext.html";

async function loadRoute() {
    const response = await fetch(route);
    const text = await response.text();
    document.getElementById("sideA").innerHTML = text;

    const val  = document.querySelector("#sideA img.line1")
    val.src = getTextURL("Hello World!");

}

loadRoute();


function getTextURL(text) {
    return `/text/${encodeURI(text)}`;
}